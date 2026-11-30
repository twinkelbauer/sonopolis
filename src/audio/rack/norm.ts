import type { ParamSpec } from '../devices/types'

export type KnobSpec = Extract<ParamSpec, { type: 'knob' }>

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/** Knob value → knob travel 0..1 (respects `log`). */
export function toNorm(s: KnobSpec, v: number) {
  return clamp01(s.log ? Math.log(v / s.min) / Math.log(s.max / s.min) : (v - s.min) / (s.max - s.min))
}

/** Knob travel 0..1 → knob value. */
export function fromNorm(s: KnobSpec, n: number) {
  return s.log ? s.min * (s.max / s.min) ** n : s.min + n * (s.max - s.min)
}
