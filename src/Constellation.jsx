import React, { createRef, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import { Color, MathUtils, Quaternion, Vector3 } from 'three'
import { regions } from './countries.js'
import { countryLabelAnchor, createCountryBorder, createCountryGeometry } from './countryGeometry.js'
import outlines from './countryOutlines.json'
import { linksByCountry, overviewLinks, rankedCountries } from './trade.js'
import { layoutTradeNetwork } from './tradeLayout.js'
import { TradeLines } from './TradeLines.jsx'

const fov = 42
const halfFovTangent = Math.tan(MathUtils.degToRad(fov / 2))
const depth = 0.016
const networkRadius = 23.5
const minCountryScale = 0.66
const maxCountryScale = 5.09
const defaultLabelCount = 5
const maxFacingDelay = MathUtils.degToRad(18)
const maxGdp = rankedCountries[0].gdp
const models = rankedCountries.map((country) => {
  const polygons = outlines[country.code]
  const geometry = createCountryGeometry(polygons, depth)
  geometry.computeBoundingBox()
  const scale = MathUtils.lerp(minCountryScale, maxCountryScale, (country.gdp / maxGdp) ** 0.78)
  const [x, y] = countryLabelAnchor(polygons)
  const color = new Color(regions[country.region])

  return {
    country, geometry, scale, color,
    sides: color.clone().multiplyScalar(0.74),
    focused: color.clone().multiplyScalar(0.8),
    anchor: new Vector3(x * scale, y * scale, depth * scale / 2),
    borderDistance: createCountryBorder(polygons, [x, y], scale),
    halfWidth: geometry.boundingBox.max.x * scale,
    halfHeight: geometry.boundingBox.max.y * scale,
  }
})
const positions = layoutTradeNetwork(models, overviewLinks, networkRadius).map((position) => new Vector3(...position))

function overviewDistance({ width, height }) {
  // Fit the whole sphere on the shorter screen axis at a fixed orbit distance.
  const tangent = halfFovTangent * Math.min(0.89, width / height * 0.92)
  return networkRadius / Math.sin(Math.atan(tangent))
}

function Country({ model, position, countryRef, showLabel, selected, onHover, onSelect }) {
  const { country, geometry, scale, color, sides, focused, anchor } = model

  return (
    <group position={position} ref={countryRef}>
      <group
        onPointerOver={(event) => {
          event.stopPropagation()
          onHover(country.code)
        }}
        onPointerOut={() => onHover((current) => current === country.code ? null : current)}
        onClick={(event) => {
          event.stopPropagation()
          if (event.delta < 5) onSelect(country)
        }}
      >
        <mesh geometry={geometry} scale={scale} renderOrder={1}>
          <meshBasicMaterial attach="material-0" color={selected ? focused : color} transparent />
          <meshBasicMaterial attach="material-1" color={sides} transparent />
        </mesh>
        {scale < 1.25 && (
          <mesh position={anchor}>
            <sphereGeometry args={[0.32, 8, 6]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        )}
      </group>
      {showLabel && (
        <Html center wrapperClass="country-label-anchor" position={anchor} zIndexRange={[20, 1]}>
          <span className="country-label">{country.name}</span>
        </Html>
      )}
    </group>
  )
}

function Network({ controls, selected, onSelect, hovered, onHover, playing }) {
  const size = useThree((state) => state.size)
  const homeDistance = overviewDistance(size)
  const countryRefs = useMemo(() => models.map(() => createRef()), [])
  const facing = useMemo(() => new Quaternion(), [])
  const reducedMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const selectedIndex = selected ? rankedCountries.indexOf(selected) : -1
  const [zoomLabels, setZoomLabels] = useState([])
  const previousZoomLabels = useRef('')
  const point = useMemo(() => new Vector3(), [])

  useFrame(({ camera, invalidate }, delta) => {
    const angle = facing.angleTo(camera.quaternion)
    const remaining = Math.min(maxFacingDelay, angle * Math.exp(-15 * Math.min(delta, 0.04)))
    if (!reducedMotion.matches && remaining > 0.002) {
      facing.slerp(camera.quaternion, 1 - remaining / angle)
      invalidate()
    } else {
      facing.copy(camera.quaternion)
    }
    for (const { current } of countryRefs) current?.quaternion.copy(facing)
    camera.updateMatrixWorld()

    const visible = []
    if (controls.current?.getDistance() < homeDistance * 0.87) {
      const focalLength = size.height * camera.zoom / (2 * halfFovTangent)
      positions.forEach((position, index) => {
        if (index < defaultLabelCount) return
        const cameraDepth = -point.copy(position).applyMatrix4(camera.matrixWorldInverse).z
        if (cameraDepth <= camera.near) return
        const model = models[index]
        const pixels = 2 * Math.max(model.halfWidth, model.halfHeight) * focalLength / cameraDepth
        if (pixels >= Math.max(24, Math.min(60, model.country.name.length * 3.8))) visible.push(index)
      })
    }
    const key = visible.join(',')
    if (key !== previousZoomLabels.current) {
      previousZoomLabels.current = key
      setZoomLabels(visible)
    }
  }, -0.5)

  return (
    <>
      <TradeLines
        links={linksByCountry[selectedIndex] ?? overviewLinks}
        models={models}
        positions={positions}
        facing={facing}
        selectedIndex={selectedIndex}
        playing={playing}
      />
      {models.map((model, index) => (
        <Country
          key={model.country.code}
          model={model}
          position={positions[index]}
          countryRef={countryRefs[index]}
          selected={index === selectedIndex}
          showLabel={index < defaultLabelCount || hovered === model.country.code || zoomLabels.includes(index)}
          onHover={onHover}
          onSelect={onSelect}
        />
      ))}
    </>
  )
}

function ViewControls({ controls, onStart }) {
  const { camera, size, invalidate } = useThree()
  const distance = overviewDistance(size)
  const previousDistance = useRef(null)

  useLayoutEffect(() => {
    const orbit = controls.current
    if (previousDistance.current === null) {
      camera.position.set(0, 0, distance)
      orbit.update()
      orbit.saveState()
    } else {
      camera.position.sub(orbit.target).multiplyScalar(distance / previousDistance.current).add(orbit.target)
      orbit.position0.set(0, 0, distance)
      orbit.update()
    }
    previousDistance.current = distance
    invalidate()
  }, [camera, controls, distance, invalidate])

  return (
    <OrbitControls ref={controls} enableDamping={false} zoomToCursor rotateSpeed={0.55} minDistance={7} maxDistance={distance * 1.9} onStart={onStart} />
  )
}

export function zoom(controls, factor) {
  if (!controls) return
  const distance = MathUtils.clamp(controls.getDistance() * factor, controls.minDistance, controls.maxDistance)
  controls.object.position.sub(controls.target).setLength(distance).add(controls.target)
  controls.update()
}

export function Constellation({ controls, selected, onSelect, playing }) {
  const [hovered, setHovered] = useState(null)

  return (
    <Canvas
      style={{ position: 'absolute', inset: 0, cursor: hovered ? 'pointer' : 'grab' }}
      onPointerLeave={() => setHovered(null)}
      camera={{ position: [0, 0, 74], fov, near: 0.1, far: 460 }}
      dpr={[1, 1.75]}
      flat
      frameloop={playing ? 'always' : 'demand'}
      fallback={<p className="scene-fallback">A WebGL browser is needed to display the trade network.</p>}
    >
      <Network controls={controls} selected={selected} onSelect={onSelect} hovered={hovered} onHover={setHovered} playing={playing} />
      <ViewControls controls={controls} onStart={() => setHovered(null)} />
    </Canvas>
  )
}
