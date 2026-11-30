/** Shared wave options and knob readout formatters for rack devices. */

export const WAVES = ['sine', 'triangle', 'sawtooth', 'square'] as const

export const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v >= 10 ? v.toFixed(0) : v.toFixed(2)) + ' Hz'
export const pct = (v: number) => `${Math.round(v * 100)} %`
export const db = (v: number) => `${v.toFixed(1)} dB`
export const sec = (v: number) => (v >= 1 ? `${v.toFixed(1)} s` : `${Math.round(v * 1000)} ms`)
export const ms = (v: number) => `${Math.round(v)} ms`
export const cents = (v: number) => `${Math.round(v)} ct`
export const int = (v: number) => String(Math.round(v))
export const fixed = (digits: number) => (v: number) => v.toFixed(digits)
