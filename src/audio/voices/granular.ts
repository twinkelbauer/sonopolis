import * as Tone from 'tone'
import { getSignal } from '../../core/signalBus'
import type { Voice } from './types'

/** Render a soft detuned chord into a buffer, so we need no sample files. Swap for a real sample in public/samples/. */
export async function renderSource(): Promise<Tone.ToneAudioBuffer> {
  return Tone.Offline(() => {
    const notes = ['D3', 'A3', 'E4', 'F#4']
    notes.forEach((n, i) => {
      const osc = new Tone.Oscillator({ frequency: n, type: i % 2 ? 'triangle' : 'sine', volume: -12 }).toDestination()
      osc.detune.value = (Math.random() - 0.5) * 20
      osc.start(0)
    })
  }, 8)
}

export async function createGranular(): Promise<Voice> {
  const buffer = await renderSource()
  const player = new Tone.GrainPlayer({ url: buffer, loop: true, grainSize: 0.2, overlap: 0.1, volume: -6 })
  player.start()

  return {
    output: player,
    update() {
      // traffic -> denser, shorter grains
      player.grainSize = 0.5 - getSignal('traffic') * 0.42
      player.overlap = 0.05 + getSignal('traffic') * 0.3
      // air quality -> detune (dirtier air = more dissonant)
      player.detune = (getSignal('airQuality') - 0.5) * 400
      // bikes -> playback speed through the buffer
      player.playbackRate = 0.5 + getSignal('bikes') * 0.8
    },
  }
}
