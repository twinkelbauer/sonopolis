import * as Tone from 'tone'
import { createAllocator } from './voiceAlloc'

/**
 * A fixed bank of mono Tone synths, each with its own panner, in place of Tone.PolySynth.
 * PolySynth drops notes once its voices are busy and shares one panner per device; this steals the
 * oldest voice instead and pans every note on its own. Retriggering a busy voice restarts its envelope
 * from the current level, so stealing doesn't click.
 */
export interface VoiceNote {
  freq: number
  /** Audio time to play at. */
  time: number
  /** Gate length in seconds (triggerAttackRelease duration). */
  dur: number
  /** Velocity 0..1. */
  vel: number
  /** -1 (left) .. 1 (right). */
  pan: number
  /** Seconds the voice counts as busy; defaults to `dur`. Use the full decay + release of the sound. */
  hold?: number
}

/** Any mono Tone instrument (Synth, FMSynth, AMSynth, MonoSynth, …). */
export type MonoVoice = Tone.ToneAudioNode & {
  triggerAttackRelease(note: number, duration: number, time?: number, velocity?: number): unknown
}

export interface VoicePool<S extends MonoVoice> {
  /** `tune` runs on the chosen voice right before it plays: apply timbre knobs there, not to all voices at once. */
  play(note: VoiceNote, tune?: (synth: S, index: number) => void): void
  dispose(): void
}

export function createVoicePool<S extends MonoVoice>(
  n: number,
  make: () => S,
  out: Tone.ToneAudioNode,
): VoicePool<S> {
  const voices = Array.from({ length: n }, () => {
    const panner = new Tone.Panner().connect(out)
    const synth = make().connect(panner)
    return { synth, panner }
  })
  const alloc = createAllocator(n)
  return {
    play({ freq, time, dur, vel, pan, hold }, tune) {
      const i = alloc.alloc(time, hold ?? dur)
      const v = voices[i]
      tune?.(v.synth, i)
      v.panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), time)
      v.synth.triggerAttackRelease(freq, dur, time, vel)
    },
    dispose() {
      voices.forEach((v) => {
        v.synth.dispose()
        v.panner.dispose()
      })
    },
  }
}
