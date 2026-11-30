/** Shared pitch helpers for tonal devices (roots, scales, MIDI → Hz). */

export const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export const SCALES: Record<string, number[]> = {
  'pent min': [0, 3, 5, 7, 10],
  'pent maj': [0, 2, 4, 7, 9],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  hirajoshi: [0, 2, 3, 7, 8],
}
export const SCALE_NAMES = Object.keys(SCALES)

/** MIDI note of a root name in an octave (C4 = 60). */
export const rootMidi = (root: string, octave: number) =>
  12 * (Math.round(octave) + 1) + ROOTS.indexOf(root as (typeof ROOTS)[number])

/** Scale degree (may exceed the scale length or be negative) → semitone offset from the root. */
export function degree(scale: string, d: number): number {
  const s = SCALES[scale] ?? SCALES['pent min']
  const oct = Math.floor(d / s.length)
  return s[((d % s.length) + s.length) % s.length] + 12 * oct
}

export const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12)

export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo)
