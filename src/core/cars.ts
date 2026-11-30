/**
 * Car counting stations: vehicles counted per 5-minute interval at ~830 infrared detectors.
 * Lives next to traffic.ts; same pattern (registry + change listeners).
 *
 *  - data/     calls setCarCounters() with the latest count per station (snapshot or update)
 *  - visuals/  renders stations sized and colored by count
 *  - audio/    may read getCarCounters() or carLoad() for density
 */

export interface CarCounter {
  /** Stable id, e.g. "car_<datastreamId>" */
  id: string
  lon: number
  lat: number
  /** Vehicles in the latest 5-minute interval (raw, typically 0..~260) */
  count: number
  /** ms epoch, end of the counted interval (the feed can be hours stale) */
  ts: number
}

/** Count at which a station reads as fully busy (load = 1). */
export const CAR_COUNT_FULL = 250

/** Raw count → 0..1. Square root so quiet streets are still visible. */
export const carLoad = (count: number) => Math.min(1, Math.sqrt(Math.max(0, count) / CAR_COUNT_FULL))

type Listener<T> = (value: T) => void

const counters = new Map<string, CarCounter>()
let snapshot: CarCounter[] = []
const listeners = new Set<Listener<CarCounter[]>>()

/** Replace or extend the known stations (merged by id). */
export function setCarCounters(list: CarCounter[]) {
  for (const c of list) counters.set(c.id, c)
  snapshot = [...counters.values()]
  listeners.forEach((l) => l(snapshot))
}

/** All known stations. Same array reference until something changes. */
export function getCarCounters(): CarCounter[] {
  return snapshot
}

export function onCarsChanged(cb: Listener<CarCounter[]>): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
