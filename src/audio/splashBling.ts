import * as Tone from 'tone'
import { pentatonic, root } from './harmony'

/**
 * "Reverby bling" for clicks on the splash screen. Bypasses the splash lowpass (goes straight to
 * the speakers) so it sparkles above the muffled city bed.
 */
let bling: { synth: Tone.PolySynth<Tone.FMSynth>; panner: Tone.Panner } | null = null

function build() {
  const reverb = new Tone.Reverb({ decay: 4.5, preDelay: 0.03, wet: 0.5 })
  const delay = new Tone.PingPongDelay({ delayTime: '8n.', feedback: 0.25, wet: 0.22 })
  const panner = new Tone.Panner(0)
  const synth = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3.01,
    modulationIndex: 9,
    oscillator: { type: 'sine' },
    modulation: { type: 'sine' },
    envelope: { attack: 0.002, decay: 1.4, sustain: 0, release: 0.8 },
    modulationEnvelope: { attack: 0.002, decay: 0.5, sustain: 0, release: 0.5 },
    volume: -14,
  })
  synth.maxPolyphony = 12
  synth.chain(panner, delay, reverb, new Tone.Limiter(-3), Tone.getDestination())
  return { synth, panner }
}

/**
 * x in -1..1 (left..right) sets pan, y in 0..1 (bottom..top) picks a pentatonic note of the
 * current harmony across two octaves above the key root (octave 5).
 */
export async function playSplashBling(x: number, y: number) {
  // the very first click also unlocks the audio context
  if (Tone.getContext().state !== 'running') await Tone.start().catch(() => {})
  if (Tone.getContext().state !== 'running') return
  bling ??= build()
  const penta = pentatonic()
  const steps = penta.length * 2
  const i = Math.max(0, Math.min(steps - 1, Math.floor(y * steps)))
  const midi = root() + 12 + penta[i % penta.length] + 12 * Math.floor(i / penta.length)
  const now = Tone.now()
  bling.panner.pan.rampTo(Math.max(-0.8, Math.min(0.8, x)), 0.01, now)
  bling.synth.triggerAttackRelease(Tone.Frequency(midi, 'midi').toFrequency(), 1.5, now, 0.7)
  // a soft octave shimmer on top
  bling.synth.triggerAttackRelease(Tone.Frequency(midi + 12, 'midi').toFrequency(), 0.8, now + 0.01, 0.2)
}
