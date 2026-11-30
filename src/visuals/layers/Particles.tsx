import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { getSignal } from '../../core/signalBus'

const COUNT = 6000
const clean = new THREE.Color('#5fd4ff')
const dirty = new THREE.Color('#ff7a3d')

/** A drifting particle cloud. traffic -> spin, waterLevel -> wave height, airQuality -> color, bikes -> size. */
export function Particles() {
  const points = useRef<THREE.Points>(null!)
  const material = useRef<THREE.PointsMaterial>(null!)

  const { positions, base } = useMemo(() => {
    const base = new Float32Array(COUNT * 3)
    for (let i = 0; i < COUNT; i++) {
      const r = 2 + Math.random() * 8
      const a = Math.random() * Math.PI * 2
      base[i * 3] = Math.cos(a) * r
      base[i * 3 + 1] = (Math.random() - 0.5) * 1.5
      base[i * 3 + 2] = Math.sin(a) * r
    }
    return { positions: base.slice(), base }
  }, [])

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    const wave = 0.2 + getSignal('waterLevel') * 2
    const pos = points.current.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < COUNT; i++) {
      const x = base[i * 3]
      const z = base[i * 3 + 2]
      pos.array[i * 3 + 1] = base[i * 3 + 1] + Math.sin(x * 0.6 + t * 0.4) * Math.cos(z * 0.6 + t * 0.3) * wave
    }
    pos.needsUpdate = true

    points.current.rotation.y += dt * (0.02 + getSignal('traffic') * 0.3)
    material.current.size = 0.02 + getSignal('bikes') * 0.06
    material.current.color.lerpColors(clean, dirty, getSignal('airQuality'))
  })

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={COUNT} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial
        ref={material}
        size={0.04}
        transparent
        opacity={0.8}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
      />
    </points>
  )
}
