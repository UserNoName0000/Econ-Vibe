const passes = 260

function projectBounds(bounds, node, x, y, perspective) {
  bounds.x = x / perspective
  bounds.y = y / perspective
  bounds.halfWidth = node.halfWidth / perspective
  bounds.halfHeight = node.halfHeight / perspective
}

function separateSilhouettes(a, b, forceA, forceB, verticalAxis, strength) {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const overlapX = a.halfWidth + b.halfWidth + 1.5 - Math.abs(dx)
  const overlapY = a.halfHeight + b.halfHeight + 1.5 - Math.abs(dy)
  if (overlapX <= 0 || overlapY <= 0) return

  const horizontal = overlapX < overlapY
  const axis = horizontal ? 0 : verticalAxis
  const overlap = horizontal ? overlapX : overlapY
  const direction = (horizontal ? dx : dy) < 0 ? -1 : 1
  forceA[axis] += strength * overlap * direction
  forceB[axis] -= strength * overlap * direction
}

// Shortest distance between every pair of countries along the drawn trade links.
function networkDistances(count, edges) {
  const distances = new Float64Array(count * count).fill(Infinity)
  for (let index = 0; index < count; index += 1) distances[index * count + index] = 0
  for (const { source, target, length } of edges) {
    const shortest = Math.min(distances[source * count + target], length)
    distances[source * count + target] = shortest
    distances[target * count + source] = shortest
  }
  for (let via = 0; via < count; via += 1) {
    for (let from = 0; from < count; from += 1) {
      const toVia = distances[from * count + via]
      if (toVia === Infinity) continue
      for (let to = 0; to < count; to += 1) {
        const total = toVia + distances[via * count + to]
        if (total < distances[from * count + to]) distances[from * count + to] = total
      }
    }
  }

  const longest = distances.reduce((most, distance) => distance < Infinity ? Math.max(most, distance) : most, 0)
  return distances.map((distance) => distance === Infinity ? longest * 1.25 : distance)
}

// Classical multidimensional scaling gives an untangled starting point that already reflects the network.
function scaleToSpace(count, distances) {
  const squared = distances.map((distance) => distance * distance)
  const rowMeans = new Float64Array(count)
  let mean = 0
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) rowMeans[row] += squared[row * count + column] / count
    mean += rowMeans[row] / count
  }

  const centred = new Float64Array(count * count)
  let shift = 0
  for (let row = 0; row < count; row += 1) {
    let rowSize = 0
    for (let column = 0; column < count; column += 1) {
      const value = -0.5 * (squared[row * count + column] - rowMeans[row] - rowMeans[column] + mean)
      centred[row * count + column] = value
      rowSize += Math.abs(value)
    }
    shift = Math.max(shift, rowSize)
  }

  // Power iteration on the shifted matrix finds the three largest positive eigenvectors.
  const positions = Array.from({ length: count }, () => [0, 0, 0])
  const axes = []
  for (let axis = 0; axis < 3; axis += 1) {
    let vector = Array.from({ length: count }, (_, index) => Math.sin(index * (axis + 1.7) + axis))
    let value = 0
    for (let iteration = 0; iteration < 300; iteration += 1) {
      const next = vector.map((entry) => entry * shift)
      for (let row = 0; row < count; row += 1) {
        for (let column = 0; column < count; column += 1) next[row] += centred[row * count + column] * vector[column]
      }
      for (const other of axes) {
        const projection = next.reduce((sum, entry, index) => sum + entry * other[index], 0)
        for (let index = 0; index < count; index += 1) next[index] -= projection * other[index]
      }
      value = Math.hypot(...next)
      if (!value) break
      vector = next.map((entry) => entry / value)
    }
    axes.push(vector)
    const scale = Math.sqrt(Math.max(0, value - shift))
    vector.forEach((entry, index) => { positions[index][axis] = entry * scale })
  }
  return positions
}

export function layoutTradeNetwork(nodes, links, radius) {
  const count = nodes.length
  const radii = nodes.map(({ halfWidth, halfHeight }) => Math.hypot(halfWidth, halfHeight))
  const limits = radii.map((modelRadius) => Math.max(0, radius - modelRadius - 0.6))

  // Judge each tie by how much it matters to the smaller partner, so small economies sit beside their main markets.
  const strongest = new Float64Array(count)
  for (const { source, target, total } of links) {
    strongest[source] = Math.max(strongest[source], total)
    strongest[target] = Math.max(strongest[target], total)
  }
  const edges = links.map(({ source, target, total }) => {
    const strength = Math.sqrt(total / Math.max(1e-9, Math.min(strongest[source], strongest[target])))
    return { source, target, strength, length: radii[source] + radii[target] + 2.2 + 3 * (1 - strength) }
  })

  // Well-connected hubs settle near the middle so their links fan outward instead of crossing the sphere.
  const reach = new Float64Array(count)
  for (const { source, target, strength } of edges) {
    reach[source] += strength
    reach[target] += strength
  }
  const maxReach = Math.max(...reach)
  const gravity = Array.from(reach, (value) => 0.004 + 4 * (value / maxReach) ** 2)

  const distances = networkDistances(count, edges)
  const positions = scaleToSpace(count, distances)
  const forces = positions.map(() => [0, 0, 0])
  const front = positions.map(() => ({}))
  const overhead = positions.map(() => ({}))
  const referenceDistance = radius * 3.2

  for (let pass = 0; pass < passes; pass += 1) {
    const settle = pass / passes
    positions.forEach(([x, y, z], index) => {
      const force = forces[index]
      force[0] = -x * gravity[index]
      force[1] = -y * gravity[index]
      force[2] = -z * gravity[index]
      projectBounds(front[index], nodes[index], x, y, 1 - z / referenceDistance)
      projectBounds(overhead[index], nodes[index], x, z, 1 - y / referenceDistance)
    })

    for (let first = 0; first < count; first += 1) {
      const [x, y, z] = positions[first]
      for (let second = first + 1; second < count; second += 1) {
        const other = positions[second]
        const dx = x - other[0]
        const dy = y - other[1]
        const dz = z - other[2]
        const length = Math.max(0.01, Math.sqrt(dx * dx + dy * dy + dz * dz))
        // Each pair eases toward its network distance, with close partners held most firmly.
        const target = distances[first * count + second]
        const spring = 0.4157 * (target - length) / target ** 1.5
        const clearance = radii[first] + radii[second] + 1.65
        const push = 1.2 * Math.max(0, clearance - length) + 180 / (length ** 2 + 4)
        const force = (spring + push) / length
        const fx = dx * force
        const fy = dy * force
        const fz = dz * force
        const forceA = forces[first]
        const forceB = forces[second]
        forceA[0] += fx
        forceA[1] += fy
        forceA[2] += fz
        forceB[0] -= fx
        forceB[1] -= fy
        forceB[2] -= fz

        separateSilhouettes(front[first], front[second], forceA, forceB, 1, 8 * settle)
        separateSilhouettes(overhead[first], overhead[second], forceA, forceB, 2, 5 * settle)
      }
    }

    // Once the structure has formed, nudge countries off links they are not part of.
    if (settle > 0.3) {
      for (const { source, target } of edges) {
        const start = positions[source]
        const end = positions[target]
        const ex = end[0] - start[0]
        const ey = end[1] - start[1]
        const ez = end[2] - start[2]
        const lengthSquared = Math.max(1e-6, ex * ex + ey * ey + ez * ez)
        for (let index = 0; index < count; index += 1) {
          if (index === source || index === target) continue
          const [x, y, z] = positions[index]
          const along = Math.min(1, Math.max(0, ((x - start[0]) * ex + (y - start[1]) * ey + (z - start[2]) * ez) / lengthSquared))
          const dx = x - (start[0] + ex * along)
          const dy = y - (start[1] + ey * along)
          const dz = z - (start[2] + ez * along)
          const distanceSquared = dx * dx + dy * dy + dz * dz
          const reach = radii[index] * 0.9 + 0.8
          if (distanceSquared >= reach * reach) continue
          const distance = Math.max(0.01, Math.sqrt(distanceSquared))
          const overlap = reach - distance
          const push = 1.2 * overlap / distance
          const force = forces[index]
          force[0] += dx * push
          force[1] += dy * push
          force[2] += dz * push
          forces[source][0] -= dx * push * (1 - along)
          forces[source][1] -= dy * push * (1 - along)
          forces[source][2] -= dz * push * (1 - along)
          forces[target][0] -= dx * push * along
          forces[target][1] -= dy * push * along
          forces[target][2] -= dz * push * along
        }
      }
    }

    let extent = 0
    positions.forEach((position, index) => {
      const [fx, fy, fz] = forces[index]
      const step = (0.72 - 0.62 * settle) / Math.max(1, Math.hypot(fx, fy, fz))
      position[0] += fx * step
      position[1] += fy * step
      position[2] += fz * step
      extent = Math.max(extent, (Math.hypot(...position) + radii[index] + 0.6) / radius)
    })

    // Scale the drawing to fill the sphere evenly, then keep every country inside it.
    const fit = 0.97 / Math.max(extent, 1e-6)
    positions.forEach((position, index) => {
      const limit = Math.min(1, limits[index] / Math.max(0.01, Math.hypot(...position) * fit))
      position[0] *= fit * limit
      position[1] *= fit * limit
      position[2] *= fit * limit
    })
  }

  return positions
}
