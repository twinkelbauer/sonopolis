import type * as Tone from 'tone'

/** A sound source. `update` is called ~20x/s; read signals with getSignal() there. */
export interface Voice {
  output: Tone.ToneAudioNode
  update(): void
}
