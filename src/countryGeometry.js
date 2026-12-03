import { ExtrudeGeometry, Path, Shape, ShapeUtils, Vector2 } from 'three'

function ringPoints(ring, clockwise) {
  const points = ring.map(([x, y]) => new Vector2(x, y))
  return ShapeUtils.isClockWise(points) === clockwise ? points : points.reverse()
}

function polygonRings([outline, ...holes]) {
  return [ringPoints(outline, true), ...holes.map((hole) => ringPoints(hole, false))]
}

function cross(a, b, point) {
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)
}

export function countryLabelAnchor(polygons) {
  const largest = polygons.map(polygonRings).reduce((best, rings) => {
    const area = Math.abs(rings.reduce((sum, ring) => sum + ShapeUtils.area(ring), 0))
    return area > best.area ? { area, rings } : best
  }, { area: 0, rings: [] })

  if (!largest.area) return [0, 0]

  const [outline, ...holes] = largest.rings
  const faces = ShapeUtils.triangulateShape(outline, holes)
  const vertices = largest.rings.flat()
  const triangles = faces.map(([i, j, k]) => {
    const a = vertices[i]
    const b = vertices[j]
    const c = vertices[k]
    const center = new Vector2().copy(a).add(b).add(c).divideScalar(3)
    return { a, b, c, center, area: Math.abs(cross(a, b, c)) / 2 }
  })

  const centroid = new Vector2()
  let area = 0
  for (const triangle of triangles) {
    centroid.addScaledVector(triangle.center, triangle.area)
    area += triangle.area
  }
  if (!area) return outline[0].toArray()
  centroid.divideScalar(area)

  const onLand = triangles.some(({ a, b, c, area }) => {
    if (!area) return false
    const ab = cross(a, b, centroid)
    const bc = cross(b, c, centroid)
    const ca = cross(c, a, centroid)
    return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0)
  })
  if (onLand) return centroid.toArray()

  // A concave outline or a hole can put the centroid outside the landmass.
  const nearest = triangles.filter((triangle) => triangle.area).reduce((best, triangle) => (
    triangle.center.distanceToSquared(centroid) < best.center.distanceToSquared(centroid) ? triangle : best
  ))
  return nearest.center.toArray()
}

export function createCountryBorder(polygons, [anchorX, anchorY], scale) {
  const edges = []
  for (const [outline] of polygons) {
    for (let index = 0; index < outline.length; index += 1) {
      const [x, y] = outline[index]
      const [nextX, nextY] = outline[(index + 1) % outline.length]
      const startX = (x - anchorX) * scale
      const startY = (y - anchorY) * scale
      const edgeX = (nextX - x) * scale
      const edgeY = (nextY - y) * scale
      edges.push(startX, startY, edgeX, edgeY, startX * edgeY - startY * edgeX)
    }
  }

  return (directionX, directionY) => {
    let reach = 0
    for (let index = 0; index < edges.length; index += 5) {
      const determinant = directionX * edges[index + 3] - directionY * edges[index + 2]
      if (Math.abs(determinant) < 1e-9) continue
      const alongEdge = (edges[index] * directionY - edges[index + 1] * directionX) / determinant
      if (alongEdge >= 0 && alongEdge <= 1) reach = Math.max(reach, edges[index + 4] / determinant)
    }
    return reach
  }
}

export function createCountryGeometry(polygons, depth = 0.25) {
  const shapes = polygons.map(polygonRings).map(([outline, ...holes]) => {
    const shape = new Shape(outline)
    shape.holes = holes.map((hole) => new Path(hole))
    return shape
  })

  return new ExtrudeGeometry(shapes, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2)
}
