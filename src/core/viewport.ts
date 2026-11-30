import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'

/**
 * What the map currently shows. Written by visuals/, read by data/ (subscriptions)
 * and audio/ (which signals may sound, pan, volume).
 *
 * Outside React: viewport.getState(), viewport.subscribe(fn)
 * In React:      useViewport((s) => s.zoom)
 */

export type Bounds = [west: number, south: number, east: number, north: number]

export interface ViewportState {
  bounds: Bounds | null
  zoom: number
  center: [lon: number, lat: number]
  /** Ids of signals inside the current bounds (debounced after panning) */
  visibleIds: string[]
  /** True when zoomed in enough and few enough signals are visible to play sound */
  audible: boolean
}

/** Tuning knobs from the concept. */
export const MIN_SOUND_ZOOM = 14
export const MAX_AUDIBLE = 40

export const viewport = createStore<ViewportState>(() => ({
  bounds: null,
  zoom: 0,
  center: [9.9937, 53.5503],
  visibleIds: [],
  audible: false,
}))

export function useViewport<T>(selector: (s: ViewportState) => T): T {
  return useStore(viewport, selector)
}

/** Project lon/lat to screen pixels. Set by the map once it exists. */
type Projector = (lon: number, lat: number) => { x: number; y: number; width: number; height: number }
let projector: Projector | null = null

export function setProjector(p: Projector | null) {
  projector = p
}

/**
 * Screen position of a point, normalized: x and y in -1..1 (0 = center).
 * Useful for stereo pan (x) and distance-to-center volume. Null before the map is ready.
 */
export function screenPosition(lon: number, lat: number): { x: number; y: number } | null {
  if (!projector) return null
  const p = projector(lon, lat)
  return { x: (p.x / p.width) * 2 - 1, y: (p.y / p.height) * 2 - 1 }
}
