import * as Tone from 'tone'
import { clock, onStep } from '../clock'
import { getSignal } from '../../core/signalBus'
import { SIGNAL_NAMES, type SignalName } from '../../core/signals'
import type { DeviceDef, ParamSpec, ParamValue } from './types'

/**
 * Roland TR-909 one-shots, streamed from github.com/ritchse/tidal-drum-machines (the library Strudel uses).
 * jsDelivr refuses that repo (> 50 MB), but raw.githubusercontent.com serves it with CORS `*`.
 * Other machines in the repo (RolandTR808, RolandTR707, LinnDrum, …) work the same way: change BASE and the file names.
 */
const BASE = 'https://raw.githubusercontent.com/ritchse/tidal-drum-machines/main/machines/RolandTR909/'

const LANES = [
  { key: 'bd', name: 'Bass drum', file: 'rolandtr909-bd/Bassdrum-01.wav', trim: -9, pattern: 'x...x...x...x...' },
  { key: 'sd', name: 'Snare drum', file: 'rolandtr909-sd/sd01.wav', trim: -3, pattern: '................' },
  { key: 'cp', name: 'Clap', file: 'rolandtr909-cp/cp01.wav', trim: 0, pattern: '....x.......x...' },
  { key: 'hh', name: 'Closed hi-hat', file: 'rolandtr909-hh/hh01.wav', trim: 0, pattern: '..x...x...x...x.' },
  { key: 'oh', name: 'Open hi-hat', file: 'rolandtr909-oh/oh01.wav', trim: 0, pattern: '................' },
  { key: 'lt', name: 'Low tom', file: 'rolandtr909-lt/lt01.wav', trim: -5, pattern: '................' },
  { key: 'rim', name: 'Rimshot', file: 'rolandtr909-rim/rs01.wav', trim: 0, pattern: '................' },
  { key: 'rd', name: 'Ride cymbal', file: 'rolandtr909-rd/rd01.wav', trim: 0, pattern: '................' },
] as const
// trim (dB): the samples are all peak-normalized, but the kick has ~14 dB more RMS than clap/hats,
// so without it the kit is all low end and pumps the master limiter.

const SOURCES = ['none', ...SIGNAL_NAMES] as const
const STEPS = 16

const laneParams: ParamSpec[] = LANES.map((l) => ({
  type: 'steps',
  key: l.key,
  label: l.key,
  hint: l.name,
  default: l.pattern,
}))

/** 909 drum machine: one step row per sound, sampled hits on the global clock. */
export const drumKit: DeviceDef = {
  id: 'drum-kit-909',
  name: '909 Kit',
  description: 'TR-909 samples, one 16-step row per drum',
  kind: 'source',
  params: [
    ...laneParams,
    { type: 'knob', key: 'kick', label: 'Kick', min: -24, max: 6, default: 0, format: (v) => `${v.toFixed(1)} dB` },
    { type: 'knob', key: 'tune', label: 'Tune', min: 0.5, max: 2, default: 1, log: true, format: (v) => `${v.toFixed(2)}×` },
    { type: 'knob', key: 'length', label: 'Length', min: 1, max: STEPS, default: STEPS, format: (v) => `${Math.round(v)}` },
    { type: 'knob', key: 'prob', label: 'Chance', min: 0, max: 1, default: 1, format: (v) => `${Math.round(v * 100)} %` },
    { type: 'select', key: 'signal', label: 'Density', options: SOURCES, default: 'none' },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -8, format: (v) => `${v.toFixed(1)} dB` },
  ],

  create(initial) {
    const out = new Tone.Volume(initial.volume as number)
    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    const urls = Object.fromEntries(LANES.map((l) => [l.key, BASE + l.file]))
    const players = new Tone.Players({ urls, fadeOut: 0.01 }).connect(out)

    const len = () => Math.max(1, Math.round(n('length')))
    const posAt = (step: number) => step % len()

    function applyLevels() {
      LANES.forEach((l) => {
        if (players.has(l.key)) players.player(l.key).volume.value = l.trim + (l.key === 'bd' ? n('kick') : 0)
      })
    }
    applyLevels()

    function applyTune() {
      LANES.forEach((l) => {
        if (players.has(l.key)) players.player(l.key).playbackRate = n('tune')
      })
    }
    applyTune()

    const off = onStep((step, time) => {
      if (!players.loaded) return
      const pos = posAt(step)
      const sig = v.signal === 'none' ? 1 : getSignal(v.signal as SignalName)
      const chance = n('prob') * sig
      for (const l of LANES) {
        if ((v[l.key] as string)?.[pos] !== 'x') continue
        if (Math.random() > chance) continue
        const p = players.player(l.key)
        p.playbackRate = n('tune')
        // Closed hat chokes the open hat, like on the real machine.
        if (l.key === 'hh') players.player('oh').stop(time)
        p.start(time)
      }
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        if (key === 'tune') applyTune()
        if (key === 'kick') applyLevels()
        if (key === 'volume') out.volume.rampTo(value as number, 0.05)
      },
      dispose() {
        off()
        setTimeout(() => {
          players.dispose()
          out.dispose()
        }, 2500)
      },
      currentStep() {
        const s = clock.getState().step
        return s < 0 ? -1 : posAt(s)
      },
    }
  },
}
