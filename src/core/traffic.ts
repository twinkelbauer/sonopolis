/**
 * Traffic light contract: discrete phase-change events from individual signals.
 * Lives next to the scalar signal bus (signalBus.ts), which stays for global ambient values.
 *
 *  - data/     calls setTrafficSignals() once, then emitPhaseChange() per event (live, mock or replay)
 *  - visuals/  renders signals, reacts to events, publishes the viewport (see viewport.ts)
 *  - audio/    listens with onPhaseChange() and plays notes
 *
 * Raw TLD state values are decoded to `Phase` before they reach this bus.
 */

export type Phase = 'red' | 'amber' | 'redAmber' | 'green' | 'off' | 'unknown'
export type SignalKind = 'car' | 'bike' | 'pedestrian' | 'other'

export interface TrafficSignal {
  /** Stable id (used for pitch hashing and map feature-state) */
  id: string
  lon: number
  lat: number
  kind: SignalKind
  intersectionId?: string
  /** Signal group ("<intersection>:<group>"); all lanes of a group switch together */
  groupId?: string
  /** Last known phase */
  phase: Phase
}

export interface PhaseChange {
  id: string
  phase: Phase
  prev: Phase
  /** ms epoch, source time */
  ts: number
}

type Listener<T> = (value: T) => void

const signals = new Map<string, TrafficSignal>()
/** Stable array, replaced on every registry change (safe for React's useSyncExternalStore). */
let snapshot: TrafficSignal[] = []
const phaseListeners = new Set<Listener<PhaseChange>>()
const registryListeners = new Set<Listener<TrafficSignal[]>>()

/** Replace or extend the known signals (merged by id). */
export function setTrafficSignals(list: TrafficSignal[]) {
  for (const s of list) signals.set(s.id, s)
  snapshot = [...signals.values()]
  registryListeners.forEach((l) => l(snapshot))
}

/** All known signals. Same array reference until the registry changes. */
export function getTrafficSignals(): TrafficSignal[] {
  return snapshot
}

export function getSignalById(id: string): TrafficSignal | undefined {
  return signals.get(id)
}

export function onSignalsChanged(cb: Listener<TrafficSignal[]>): () => void {
  registryListeners.add(cb)
  return () => registryListeners.delete(cb)
}

/** Publish a phase change. Updates the registry, then notifies listeners. */
export function emitPhaseChange(e: PhaseChange) {
  const s = signals.get(e.id)
  if (s) s.phase = e.phase
  phaseListeners.forEach((l) => l(e))
}

export function onPhaseChange(cb: Listener<PhaseChange>): () => void {
  phaseListeners.add(cb)
  return () => phaseListeners.delete(cb)
}
