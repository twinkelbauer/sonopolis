import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { LAYERS } from './layers'
import { Effects } from './post/Effects'

export function Scene() {
  return (
    <Canvas camera={{ position: [0, 4, 12], fov: 50 }} dpr={[1, 2]}>
      <color attach="background" args={['#05070c']} />
      <fog attach="fog" args={['#05070c', 8, 24]} />
      <ambientLight intensity={0.3} />
      {LAYERS.map((Layer, i) => (
        <Layer key={i} />
      ))}
      <OrbitControls autoRotate autoRotateSpeed={0.2} enablePan={false} />
      <Effects />
    </Canvas>
  )
}
