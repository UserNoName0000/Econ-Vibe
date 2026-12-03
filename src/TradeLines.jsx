import React, { createRef, useMemo, useRef } from 'react'
import { Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Color, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { largestDirectionalTrade, tradeColors } from './trade.js'

const lineWidth = 2
const flowSpeed = 30

function makeBatches(links, selectedIndex) {
  const groups = new Map()
  for (const link of links) {
    const phase = ((link.source * 97 + link.target * 53) % 197) / 197
    const directions = [link.sourceExports, link.targetExports].flatMap((value, index) => {
      if (!(value > 0)) return []
      const magnitude = Math.sqrt(value / largestDirectionalTrade)
      return [{
        reverse: index === 1,
        radius: 1.05 + 4.55 * magnitude,
        count: 2 + Math.round(4 * magnitude),
        progress: (phase + index * 0.43) % 1,
      }]
    })
    const lanes = selectedIndex < 0
      ? [{ color: tradeColors.overview, offset: 0, directions }]
      : directions.map((direction) => {
        const exporter = direction.reverse ? link.target : link.source
        const outgoing = exporter === selectedIndex
        return {
          color: outgoing ? tradeColors.export : tradeColors.import,
          offset: directions.length === 2 ? (outgoing ? 3.25 : -3.25) : 0,
          directions: [direction],
        }
      })
    for (const { color, offset, directions } of lanes) {
      if (!groups.has(color)) {
        groups.set(color, { color, tint: new Color(color), routes: [], ref: createRef() })
      }
      groups.get(color).routes.push({
        source: link.source,
        target: link.target,
        offset,
        start: new Vector3(),
        end: new Vector3(),
        pixels: 0,
        directions,
      })
    }
  }

  return [...groups.values()].map((batch) => ({
    ...batch,
    points: Array(batch.routes.length * 6).fill(0),
  }))
}

function findBorder(borderDistance, origin, destination, eye, result) {
  // Intersect the sightline to the partner with this country's plane.
  const planeFraction = (origin.z - eye.z) / (destination.z - eye.z)
  if (!(planeFraction > 0)) return false
  const dx = eye.x + (destination.x - eye.x) * planeFraction - origin.x
  const dy = eye.y + (destination.y - eye.y) * planeFraction - origin.y
  const length = Math.hypot(dx, dy)
  if (length < 1e-6 || !Number.isFinite(length)) return false

  const unitX = dx / length
  const unitY = dy / length
  const reach = borderDistance(unitX, unitY)
  if (reach === 0) return false
  result.set(origin.x + unitX * reach, origin.y + unitY * reach, origin.z)
  return true
}

function updateLines(batches, models, positions, facing, frame, camera, size) {
  const { anchors, inverse, eye, start, end, point } = frame
  inverse.copy(facing).invert()
  eye.setFromMatrixPosition(camera.matrixWorld).applyQuaternion(inverse)
  anchors.forEach(({ local, screen }, index) => {
    local.copy(positions[index]).applyQuaternion(inverse).add(models[index].anchor)
    screen.copy(local).applyQuaternion(facing).project(camera)
  })

  for (const { ref, routes } of batches) {
    const geometry = ref.current?.geometry
    if (!geometry) continue
    const buffer = geometry.getAttribute('instanceStart').data
    let count = 0

    for (const route of routes) {
      const { source, target } = route
      route.pixels = 0
      const a = anchors[source]
      const b = anchors[target]
      if (Math.abs(a.screen.z) >= 1 || Math.abs(b.screen.z) >= 1) continue
      const dx = b.screen.x - a.screen.x
      const dy = b.screen.y - a.screen.y
      const pixels = Math.hypot(dx * size.width, dy * size.height) / 2
      const gap = 2 + lineWidth / 2
      if (pixels <= 2 * gap) continue

      if (!findBorder(models[source].borderDistance, a.local, b.local, eye, start)) continue
      if (!findBorder(models[target].borderDistance, b.local, a.local, eye, end)) continue
      start.applyQuaternion(facing).project(camera)
      end.applyQuaternion(facing).project(camera)

      // Trim in screen space to keep the gap at the border consistent.
      const lengthSquared = dx * dx + dy * dy
      const startFraction = ((start.x - a.screen.x) * dx + (start.y - a.screen.y) * dy) / lengthSquared + gap / pixels
      const endFraction = ((end.x - a.screen.x) * dx + (end.y - a.screen.y) * dy) / lengthSquared - gap / pixels
      if (!(startFraction < endFraction)) continue
      const offsetX = -dy * size.height * route.offset / (pixels * size.width)
      const offsetY = dx * size.width * route.offset / (pixels * size.height)
      route.start.set(a.screen.x + dx * startFraction + offsetX, a.screen.y + dy * startFraction + offsetY, start.z).unproject(camera)
      route.end.set(a.screen.x + dx * endFraction + offsetX, a.screen.y + dy * endFraction + offsetY, end.z).unproject(camera)
      route.startDepth = -point.copy(route.start).applyMatrix4(camera.matrixWorldInverse).z
      route.endDepth = -point.copy(route.end).applyMatrix4(camera.matrixWorldInverse).z
      route.pixels = (endFraction - startFraction) * pixels

      route.start.toArray(buffer.array, count * 6)
      route.end.toArray(buffer.array, count * 6 + 3)
      count += 1
    }

    geometry.instanceCount = count
    buffer.needsUpdate = true
  }
}

function updateDots(mesh, batches, transform, seconds, radiusScale) {
  let count = 0
  for (const { routes, tint } of batches) {
    for (const { start, end, pixels, startDepth, endDepth, directions } of routes) {
      if (pixels === 0) continue
      for (const direction of directions) {
        direction.progress = (direction.progress + flowSpeed * seconds / Math.max(1, pixels)) % 1
        const spacing = Math.max(6, direction.radius * 2 + 2)
        const visibleDots = Math.min(direction.count, Math.max(1, Math.floor(pixels / spacing)))
        for (let index = 0; index < visibleDots; index += 1) {
          const progress = (direction.progress + index / visibleDots) % 1
          const screenFraction = direction.reverse ? 1 - progress : progress
          // Account for perspective so the dots move at an even speed along the screen.
          const fraction = screenFraction * startDepth / ((1 - screenFraction) * endDepth + screenFraction * startDepth)
          const depth = MathUtils.lerp(startDepth, endDepth, fraction)
          transform.position.lerpVectors(start, end, fraction)
          transform.scale.setScalar(direction.radius * depth * radiusScale)
          transform.updateMatrix()
          mesh.setMatrixAt(count, transform.matrix)
          mesh.setColorAt(count, tint)
          count += 1
        }
      }
    }
  }
  mesh.count = count
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}

export function TradeLines({ links, models, positions, facing, selectedIndex, playing }) {
  const batches = useMemo(() => makeBatches(links, selectedIndex), [links, selectedIndex])
  const capacity = batches.reduce((sum, batch) => (
    sum + batch.routes.reduce((count, route) => (
      count + route.directions.reduce((total, direction) => total + direction.count, 0)
    ), 0)
  ), 0)
  const dots = useRef(null)
  const frame = useMemo(() => ({
    anchors: models.map(() => ({ local: new Vector3(), screen: new Vector3() })),
    inverse: new Quaternion(),
    eye: new Vector3(),
    start: new Vector3(),
    end: new Vector3(),
    point: new Vector3(),
    transform: new Object3D(),
    cameraMatrix: new Matrix4(),
    projection: new Matrix4(),
    facing: new Quaternion(),
  }), [models])

  useFrame(({ camera, size }, delta) => {
    const dirty = frame.batches !== batches
      || frame.width !== size.width || frame.height !== size.height
      || !frame.cameraMatrix.equals(camera.matrixWorld) || !frame.projection.equals(camera.projectionMatrix)
      || !frame.facing.equals(facing)
    if (dirty) {
      updateLines(batches, models, positions, facing, frame, camera, size)
      frame.batches = batches
      frame.width = size.width
      frame.height = size.height
      frame.cameraMatrix.copy(camera.matrixWorld)
      frame.projection.copy(camera.projectionMatrix)
      frame.facing.copy(facing)
    }

    if (dots.current && (playing || dirty)) {
      const inverseFocalLength = 2 / (size.height * camera.projectionMatrix.elements[5])
      const dotScale = MathUtils.clamp(Math.min(size.width, size.height) / 550, 0.7, 1)
      updateDots(dots.current, batches, frame.transform, playing ? Math.min(delta, 0.05) : 0, dotScale * inverseFocalLength)
    }
  }, -0.25)

  return (
    <>
      {batches.map(({ ref, color, points }) => (
        <Line key={color} ref={ref} segments points={points} color={color} lineWidth={lineWidth} transparent
          opacity={selectedIndex >= 0 ? 0.12 : 0.07} depthWrite={false} frustumCulled={false} />
      ))}
      <instancedMesh ref={dots} args={[undefined, undefined, capacity]} frustumCulled={false} renderOrder={0.5}>
        <sphereGeometry args={[1, 10, 6]} />
        <meshBasicMaterial transparent opacity={0.93} depthWrite={false} />
      </instancedMesh>
    </>
  )
}
