import * as Tone from 'tone'
import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'

/**
 * Global clock: one shared tempo for everything rhythmic (step sequencers, quantized triggers).
 * Wraps Tone's Transport and ticks once per 16th note.
 *
 *  - Audio:  onStep((step, time) => synth.triggerAttackRelease(note, '16n', time))
 *            `step` counts 16ths since the clock started; `time` is the exact audio time. Always schedule at `time`.
 *  - UI:     useClock((s) => s.step) re-renders in sync with what you hear.
 */

export interface ClockState {
  bpm: number
  running: boolean
  /** 16th-note counter, updated in sync with the audio (for playheads). -1 when stopped. */
  step: number
}

export const clock = createStore<ClockState>(() => ({ bpm: 96, running: false, step: -1 }))

export function useClock<T>(selector: (s: ClockState) => T): T {
  return useStore(clock, selector)
}

type StepListener = (step: number, time: number) => void
const listeners = new Set<StepListener>()

/** Called on every 16th note with the step counter and the audio time to schedule at. */
export function onStep(cb: StepListener): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

let scheduled = false

function ensureScheduled() {
  if (scheduled) return
  scheduled = true
  const transport = Tone.getTransport()
  transport.bpm.value = clock.getState().bpm
  transport.scheduleRepeat((time) => {
    const step = Math.round(transport.getTicksAtTime(time) / (transport.PPQ / 4))
    listeners.forEach((l) => l(step, time))
    Tone.getDraw().schedule(() => {
      if (clock.getState().running) clock.setState({ step })
    }, time)
  }, '16n')
}

export function startClock() {
  ensureScheduled()
  const transport = Tone.getTransport()
  if (transport.state !== 'started') transport.start('+0.05')
  clock.setState({ running: true })
}

export function stopClock() {
  Tone.getTransport().stop()
  clock.setState({ running: false, step: -1 })
}

export function setBpm(bpm: number) {
  Tone.getTransport().bpm.rampTo(bpm, 0.1)
  clock.setState({ bpm })
}

/** Grid choices for event-driven devices (a light switch lands on the next 16th or 8th). */
export const GRIDS = ['off', '16n', '8n'] as const

/**
 * Audio time for an event that should land on the beat grid: the next `grid` subdivision while the clock runs,
 * otherwise (grid 'off' or clock stopped) right now on the audio clock.
 */
export function gridTime(grid: string): number {
  const transport = Tone.getTransport()
  if (grid === 'off' || !clock.getState().running || transport.state !== 'started') return Tone.immediate() + 0.005
  return transport.nextSubdivision(grid as Tone.Unit.Time)
}
