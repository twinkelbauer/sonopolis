import * as Tone from 'tone'
import { getSignal } from '../../core/signalBus'

/**
 * Master FX: filter -> delay -> reverb -> trim -> compressor -> limiter -> speakers.
 *
 * Every track strip sums in at 0 dB. The trim gives the dynamics some headroom, the compressor does
 * the slow, gentle levelling, and the limiter only catches what is left. Before, the limiter alone
 * (ratio 20, 10 ms release) sat right on the sum's peaks and ducked the whole mix on every hit.
 */
const MASTER_TRIM_DB = -6
/** Log gain reduction below this (dB) so heavy ducking shows up in the console. */
const GR_LOG_DB = -6
const GR_LOG_INTERVAL_MS = 2000

export interface MasterStats {
  /** Peak after the limiter, dBFS (-Infinity when silent). */
  peakDb: number
  /** Compressor plus limiter gain reduction, dB (0 or negative). */
  reductionDb: number
}

let stats: (() => MasterStats) | null = null
/** Live master levels for the rack's readout. Silent until the chain exists. */
export const getMasterStats = (): MasterStats => stats?.() ?? { peakDb: -Infinity, reductionDb: 0 }

export async function createFxChain() {
  const filter = new Tone.Filter({ type: 'lowpass', frequency: 2000, Q: 0.7 })
  // Kept short so a triggered note dies out within a few seconds instead of washing on forever.
  const delay = new Tone.FeedbackDelay({ delayTime: '4n.', feedback: 0.2, wet: 0.2 })
  // Presets add their own 3-10 s reverbs per track, so the master one only glues.
  const reverb = new Tone.Reverb({ decay: 3.5, preDelay: 0.03, wet: 0.22 })
  const trim = new Tone.Volume(MASTER_TRIM_DB)
  // 10 ms attack keeps bell and drum transients, 250 ms release avoids pumping on dense events.
  const comp = new Tone.Compressor({ threshold: -18, ratio: 3, knee: 10, attack: 0.01, release: 0.25 })
  const limiter = new Tone.Limiter(-1)
  const meter = new Tone.Meter({ smoothing: 0.9 })
  await reverb.ready
  filter.chain(delay, reverb, trim, comp, limiter, Tone.getDestination())
  limiter.connect(meter)

  const read = (): MasterStats => {
    const v = meter.getValue()
    return { peakDb: Array.isArray(v) ? Math.max(...v) : v, reductionDb: comp.reduction + limiter.reduction }
  }
  stats = read
  let lastLog = 0

  return {
    input: filter as Tone.ToneAudioNode,
    output: limiter as Tone.ToneAudioNode,
    update() {
      // water level (tide) -> filter opens with high tide
      filter.frequency.rampTo(300 + getSignal('waterLevel') ** 2 * 6000, 0.1)
      // bikes -> delay feedback
      delay.feedback.rampTo(0.12 + getSignal('bikes') * 0.23, 0.1)

      const { reductionDb } = read()
      const now = performance.now()
      if (reductionDb < GR_LOG_DB && now - lastLog > GR_LOG_INTERVAL_MS) {
        lastLog = now
        console.info(`[audio] master GR ${reductionDb.toFixed(1)} dB: the mix is pushing the compressor`)
      }
    },
  }
}
