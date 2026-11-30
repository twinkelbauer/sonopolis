import { createStore } from 'zustand/vanilla'
import { getSignalById, getTrafficSignals, onSignalsChanged, type PhaseChange, type TrafficSignal } from './traffic'
import { MIN_SOUND_ZOOM, viewport } from './viewport'

/**
 * Listening focus: only the intersections nearest the screen center are audible, so the music
 * follows what the map shows. Written here (from viewport + registry), read by audio (which lights
 * may sound, how loud) and visuals (which lights to highlight).
 *
 *  - inFocus(id) / focusGain(id): gate and loudness for a light
 *  - createDeduper(): lanes of one signal group switch together; play each group switch once
 */

export const DEFAULT_FOCUS = 4
/** Loudness at the outermost focused intersection (1 at the center). */
const EDGE_GAIN = 0.45

export interface ListeningState {
  /** Number of intersections in focus */
  size: number
  /** Zoomed in enough for sound (MIN_SOUND_ZOOM); visuals only highlight while active */
  active: boolean
  /** Focused intersections, nearest first: key, centroid, loudness */
  focus: { key: string; lon: number; lat: number; gain: number }[]
  /** Signal ids of all lanes at the focused intersections → loudness */
  gains: Map<string, number>
  /** Increments on every change (use as a deck.gl updateTrigger) */
  version: number
}

export const listening = createStore<ListeningState>(() => ({
  size: DEFAULT_FOCUS,
  active: false,
  focus: [],
  gains: new Map(),
  version: 0,
}))

const intersectionOf = (s: TrafficSignal) => s.intersectionId ?? s.id

function recompute() {
  const vp = viewport.getState()
  const size = listening.getState().size
  if (!vp.bounds) return
  const [w, s, e, n] = vp.bounds
  const [cx, cy] = vp.center
  const kx = Math.cos((cy * Math.PI) / 180)

  const sums = new Map<string, { lon: number; lat: number; n: number; ids: string[] }>()
  for (const sig of getTrafficSignals()) {
    if (sig.lon < w || sig.lon > e || sig.lat < s || sig.lat > n) continue
    const key = intersectionOf(sig)
    const a = sums.get(key) ?? { lon: 0, lat: 0, n: 0, ids: [] }
    a.lon += sig.lon
    a.lat += sig.lat
    a.n++
    a.ids.push(sig.id)
    sums.set(key, a)
  }

  const ranked = [...sums]
    .map(([key, a]) => ({ key, lon: a.lon / a.n, lat: a.lat / a.n, ids: a.ids }))
    .map((x) => ({ ...x, d: Math.hypot((x.lon - cx) * kx, x.lat - cy) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, size)
  const far = ranked.length ? ranked[ranked.length - 1].d || 1 : 1

  const gains = new Map<string, number>()
  const focus = ranked.map((x) => {
    const gain = 1 - (1 - EDGE_GAIN) * (x.d / far)
    x.ids.forEach((id) => gains.set(id, gain))
    return { key: x.key, lon: x.lon, lat: x.lat, gain }
  })

  const prev = listening.getState()
  const sameFocus = prev.focus.length === focus.length && prev.focus.every((f, i) => f.key === focus[i].key) && prev.gains.size === gains.size
  const active = vp.zoom >= MIN_SOUND_ZOOM
  if (sameFocus && prev.active === active) return
  listening.setState({ focus, gains, active, version: prev.version + 1 })
}

viewport.subscribe((s, prev) => {
  if (s.bounds !== prev.bounds || s.center !== prev.center || s.zoom !== prev.zoom) recompute()
})
// New lights join the registry on their first phase change; refresh at most every 500 ms.
let pending: ReturnType<typeof setTimeout> | undefined
onSignalsChanged(() => {
  if (pending) return
  pending = setTimeout(() => {
    pending = undefined
    recompute()
  }, 500)
})

export function setFocusSize(size: number) {
  const n = Math.max(1, Math.round(size))
  if (n === listening.getState().size) return
  listening.setState({ size: n })
  recompute()
}

/** True if the light belongs to a focused intersection. */
export const inFocus = (id: string) => listening.getState().gains.has(id)

/** Loudness 0..1 for a light: 1 at the center intersection, EDGE_GAIN at the outermost focused one, 0 outside. */
export const focusGain = (id: string) => listening.getState().gains.get(id) ?? 0

/**
 * Lanes of one signal group switch at the same moment. The returned check is true only for the first
 * event per group and phase within `windowMs`, so a group switch plays one note, not one per lane.
 * Each consumer creates its own deduper.
 */
export function createDeduper(windowMs = 2000): (e: PhaseChange) => boolean {
  const last = new Map<string, number>()
  return (e) => {
    const key = `${getSignalById(e.id)?.groupId ?? e.id}|${e.phase}`
    const now = performance.now()
    const t = last.get(key)
    last.set(key, now)
    if (last.size > 5000) last.clear()
    return t === undefined || now - t > windowMs
  }
}
