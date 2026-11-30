import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'
import { districtAt } from '../core/districts'
import type { Phase } from '../core/traffic'
import { viewport } from '../core/viewport'
import { clock, onStep } from './clock'

/**
 * Shared harmony (docs/planning/audio-harmony.md): each district (Bezirk) has its own key,
 * north/south picks the mode, west/east the chord color, and a two-chord vamp flips every 4 bars.
 * Pitched devices ask this store for notes instead of choosing their own root or scale.
 */

/** Default key (D4), used outside Hamburg and before the map reports a position. */
export const ROOT = 62

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

/**
 * Key per district as a pitch class. Neighbors sit one step apart on the circle of fifths where possible
 * (C-G-D-A-E-B, F next to C), so crossing a border changes only a note or two.
 */
const DISTRICT_KEYS: Record<string, number> = {
  'Hamburg-Mitte': 2, // D
  Eimsbüttel: 7, // G
  'Hamburg-Nord': 9, // A
  Altona: 0, // C
  Wandsbek: 4, // E
  Bergedorf: 11, // B
  Harburg: 5, // F
}

/** Root MIDI note for a map position: the district's key within D4 -5..+6 semitones, so registers stay put. */
function rootAt(lon: number, lat: number, fallback: number): number {
  const name = districtAt(lon, lat)
  const pc = name ? DISTRICT_KEYS[name] : undefined
  if (pc === undefined) return fallback
  return ROOT + ((((pc - (ROOT % 12) + 6) % 12) + 12) % 12) - 6
}

interface Mode {
  name: string
  intervals: number[]
  /** Scale degree (0-based) of the vamp's second chord, the one carrying the mode's color note */
  vamp: number
  numeral: string
  /** Consonant top layer: no half steps, so overlapping bell tails never clash */
  pentatonic: number[]
}

/** Bright → dark, neighbors differ by exactly one note. Index 0 is the northernmost band. */
export const MODES: Mode[] = [
  { name: 'lydian', intervals: [0, 2, 4, 6, 7, 9, 11], vamp: 1, numeral: 'II', pentatonic: [0, 2, 4, 7, 9] },
  { name: 'ionian', intervals: [0, 2, 4, 5, 7, 9, 11], vamp: 3, numeral: 'IV', pentatonic: [0, 2, 4, 7, 9] },
  { name: 'mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10], vamp: 6, numeral: 'bVII', pentatonic: [0, 2, 4, 7, 10] },
  { name: 'dorian', intervals: [0, 2, 3, 5, 7, 9, 10], vamp: 3, numeral: 'IV', pentatonic: [0, 3, 5, 7, 10] },
  { name: 'aeolian', intervals: [0, 2, 3, 5, 7, 8, 10], vamp: 5, numeral: 'bVI', pentatonic: [0, 3, 5, 7, 10] },
]

/** Chord shapes as scale-degree offsets from the chord root, so they always stay inside the mode. */
export const COLORS: { name: string; degrees: number[] }[] = [
  { name: 'triad', degrees: [0, 2, 4] },
  { name: 'add9', degrees: [0, 2, 4, 8] },
  { name: '7th', degrees: [0, 2, 4, 6] },
  { name: 'sus2', degrees: [0, 1, 4] },
]

/**
 * Band edges = quantiles of the 8,669 traffic lights that reported a state on 2026-11-30 (whole city,
 * fetched once from the backend). Computed offline because the frontend registry only holds lights
 * near the viewport, so runtime quantiles would always center on wherever the map is.
 */
const LAT_EDGES = [53.493, 53.5689, 53.5841, 53.6036] // south → north, 5 bands
const LON_EDGES = [9.9688, 10.0199, 10.0712] // west → east, 4 bands
const HYSTERESIS = 0.15
const BAR = 16 // 16ths per bar
const VAMP_BARS = 4

export interface HarmonyState {
  root: number
  /** 0..4, lydian..aeolian (north/south band) */
  modeIndex: number
  /** 0..3, triad..sus (west/east band) */
  colorIndex: number
  /** Vamp position, flips every 4 bars while the clock runs */
  chordIndex: 0 | 1
}

/** Band index for a value, ascending (0 = below the first edge). */
const bandOf = (edges: number[], x: number) => edges.filter((e) => x >= e).length

/** Width of a band; the open outer bands borrow their neighbor's width. */
function bandWidth(edges: number[], band: number): number {
  const i = Math.min(Math.max(band, 1), edges.length - 1)
  return edges[i] - edges[i - 1]
}

/** Stay in `current` unless x left it by more than 15% of its width. */
function withHysteresis(edges: number[], current: number, x: number): number {
  const margin = HYSTERESIS * bandWidth(edges, current)
  const lo = current === 0 ? -Infinity : edges[current - 1] - margin
  const hi = current === edges.length ? Infinity : edges[current] + margin
  return x >= lo && x < hi ? current : bandOf(edges, x)
}

const [lon0, lat0] = viewport.getState().center
export const harmony = createStore<HarmonyState>(() => ({
  root: rootAt(lon0, lat0, ROOT),
  modeIndex: LAT_EDGES.length - bandOf(LAT_EDGES, lat0),
  colorIndex: bandOf(LON_EDGES, lon0),
  chordIndex: 0,
}))

export function useHarmony<T>(sel: (s: HarmonyState) => T): T {
  return useStore(harmony, sel)
}

const mode = () => MODES[harmony.getState().modeIndex]

/** Current key root as MIDI note (around D4). */
export const root = () => harmony.getState().root

/** Semitone offset of a (possibly negative or >7) scale degree in the current mode. */
function degreeSemis(d: number): number {
  const iv = mode().intervals
  const oct = Math.floor(d / iv.length)
  return iv[((d % iv.length) + iv.length) % iv.length] + 12 * oct
}

/** Current mode intervals. */
export const scale = () => mode().intervals
export const pentatonic = () => mode().pentatonic

const chordRootDegree = () => (harmony.getState().chordIndex === 0 ? 0 : mode().vamp)

/** MIDI notes of the current chord including its color, around the key root. */
export function chordTones(): number[] {
  const r = chordRootDegree()
  return COLORS[harmony.getState().colorIndex].degrees.map((d) => root() + degreeSemis(r + d))
}

/** Root or fifth of the current chord in octave 2 (D2..C#3, 73..139 Hz). */
export function bassNote(useFifth: boolean): number {
  const semis = root() - ROOT + degreeSemis(chordRootDegree() + (useFifth ? 4 : 0))
  return 38 + (((semis % 12) + 12) % 12)
}

export function isChordTone(midi: number): boolean {
  return chordTones().some((n) => (n - midi) % 12 === 0)
}

/** FNV-1a, same as signalBells, so a light's slot is stable across sessions. */
export function hashId(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Note for a light's phase. The hash picks a slot (index into the pool plus an octave offset), not a note,
 * so when the harmony changes the light keeps its place in the contour.
 *   red → bass (root or fifth), amber/redAmber → chord tones in octave 3..4, green → pentatonic in octave 5..6.
 */
export function noteFor(id: string, phase: Phase): number {
  const h = hashId(id)
  const octUp = 12 * ((h >>> 8) % 2)
  if (phase === 'red') return bassNote(h % 2 === 1)
  if (phase === 'amber' || phase === 'redAmber') {
    const tones = chordTones().map((n) => ((n - root()) % 12 + 12) % 12)
    return root() - 12 + tones[h % tones.length] + octUp
  }
  const p = pentatonic()
  return root() + 12 + p[h % p.length] + octUp
}

export function describe(s: HarmonyState = harmony.getState()): string {
  const m = MODES[s.modeIndex]
  return `${NOTE_NAMES[s.root % 12]} ${m.name} · ${COLORS[s.colorIndex].name} · ${s.chordIndex === 0 ? 'I' : m.numeral}`
}

// --- Band tracking: a change must hold for one bar, then lands on the next bar line. ---

let pending: { root: number; modeIndex: number; colorIndex: number } | null = null
let bars = 0

function evaluateBands(atBarLine: boolean) {
  const s = harmony.getState()
  const [lon, lat] = viewport.getState().center
  const latBand = withHysteresis(LAT_EDGES, LAT_EDGES.length - s.modeIndex, lat)
  const target = {
    root: rootAt(lon, lat, s.root),
    modeIndex: LAT_EDGES.length - latBand,
    colorIndex: withHysteresis(LON_EDGES, s.colorIndex, lon),
  }
  const changed = target.root !== s.root || target.modeIndex !== s.modeIndex || target.colorIndex !== s.colorIndex
  if (!changed) {
    pending = null
    return
  }
  const held =
    pending && pending.root === target.root && pending.modeIndex === target.modeIndex && pending.colorIndex === target.colorIndex
  if (held && atBarLine) {
    harmony.setState(target)
    pending = null
  } else {
    pending = target
  }
}

onStep((step) => {
  if (step % BAR !== 0) return
  evaluateBands(true)
  bars++
  if (bars % VAMP_BARS === 0) harmony.setState({ chordIndex: harmony.getState().chordIndex === 0 ? 1 : 0 })
})

// Clock stopped: stay on the tonic, but keep following the map at roughly one bar per check.
setInterval(() => {
  if (clock.getState().running) return
  if (harmony.getState().chordIndex !== 0) harmony.setState({ chordIndex: 0 })
  evaluateBands(true)
}, 2500)

harmony.subscribe((s, prev) => {
  if (s.root !== prev.root || s.modeIndex !== prev.modeIndex || s.colorIndex !== prev.colorIndex || s.chordIndex !== prev.chordIndex) {
    console.info(`[harmony] ${describe(s)}`)
  }
})
console.info(`[harmony] ${describe()}`)
