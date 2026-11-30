import * as Tone from 'tone'
import { getSignal } from '../../core/signalBus'

/** Master FX: filter -> delay -> long reverb -> limiter -> speakers. */
export async function createFxChain() {
  const filter = new Tone.Filter({ type: 'lowpass', frequency: 2000, Q: 0.7 })
  const delay = new Tone.FeedbackDelay({ delayTime: '4n.', feedback: 0.45, wet: 0.35 })
  const reverb = new Tone.Reverb({ decay: 14, preDelay: 0.05, wet: 0.6 })
  const limiter = new Tone.Limiter(-1)
  await reverb.ready
  filter.chain(delay, reverb, limiter, Tone.getDestination())

  return {
    input: filter as Tone.ToneAudioNode,
    output: limiter as Tone.ToneAudioNode,
    update() {
      // water level (tide) -> filter opens with high tide
      filter.frequency.rampTo(300 + getSignal('waterLevel') ** 2 * 6000, 0.1)
      // bikes -> delay feedback
      delay.feedback.rampTo(0.2 + getSignal('bikes') * 0.5, 0.1)
    },
  }
}
