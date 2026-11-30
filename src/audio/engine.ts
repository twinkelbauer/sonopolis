import * as Tone from 'tone'
import { startClock } from './clock'
import { createFxChain } from './fx/chain'
import { VOICES } from './voices'

let started = false

let resolveMaster!: (node: Tone.ToneAudioNode) => void
const masterInput = new Promise<Tone.ToneAudioNode>((r) => (resolveMaster = r))

/** Input of the master FX chain. Resolves once startAudio() has run. Rack devices connect here. */
export const getMasterInput = () => masterInput

/** Must be called from a user gesture (click). */
export async function startAudio() {
  if (started) return
  started = true
  await Tone.start()

  const fx = await createFxChain()
  resolveMaster(fx.input)
  const voices = await Promise.all(VOICES.map((make) => make()))
  voices.forEach((v) => v.output.connect(fx.input))

  // Control loop: push signal values into audio params ~20x/s.
  setInterval(() => {
    fx.update()
    voices.forEach((v) => v.update())
  }, 50)

  startClock()
  console.info('[audio] started')
}
