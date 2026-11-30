import { Bloom, EffectComposer, Noise, Vignette } from '@react-three/postprocessing'

export function Effects() {
  return (
    <EffectComposer>
      <Bloom intensity={1.2} luminanceThreshold={0.1} luminanceSmoothing={0.9} mipmapBlur />
      <Noise opacity={0.06} />
      <Vignette offset={0.3} darkness={0.8} />
    </EffectComposer>
  )
}
