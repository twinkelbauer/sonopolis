import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { getSlot } from '../rack/graph'
import { fromNorm, type KnobSpec } from '../rack/norm'

/**
 * Modulator → knob mappings (Ableton-style "Map"). Lives outside React so modulation keeps running.
 *
 * A mapping drives one knob param of one rack device from a modulator's `modValue()` (0..1),
 * scaled into `min..max` of the knob's travel (normalized, so log knobs sweep musically).
 * A switched-off modulator freezes its knobs. While mapped, the rack's stored value is the knob's
 * base: it is restored when the mapping goes.
 *
 * Outside React: modulation.getState(). In React: useModulation(selector).
 */
export interface Mapping {
  id: number
  modUid: number
  targetUid: number
  key: string
  /** Knob travel 0..1 at modulator value 0 and 1. */
  min: number
  max: number
}

interface ModulationState {
  mappings: Mapping[]
  /** Modulator uid currently waiting for a knob click, or null. */
  learning: number | null
}

export const modulation = createStore<ModulationState>(() => ({ mappings: [], learning: null }))

export function useModulation<T>(selector: (s: ModulationState) => T): T {
  return useStore(modulation, selector)
}

let nextId = 1
const liveValues = new Map<string, number>()
const liveKey = (uid: number, key: string) => `${uid}:${key}`

/** Current knob travel 0..1 of a mapped param (for the knob's modulation ring). */
export const liveValue = (uid: number, key: string) => liveValues.get(liveKey(uid, key))

export function startLearn(modUid: number | null) {
  modulation.setState({ learning: modUid })
}

/** Maps a knob to the learning modulator. A param has at most one modulator: an existing mapping is replaced. */
export function mapKnob(targetUid: number, key: string, current: number) {
  const { learning, mappings } = modulation.getState()
  if (learning === null) return
  const m: Mapping = { id: nextId++, modUid: learning, targetUid, key, min: current, max: current < 0.99 ? 1 : 0 }
  modulation.setState({
    learning: null,
    mappings: [...mappings.filter((x) => !(x.targetUid === targetUid && x.key === key)), m],
  })
}

/** Adds ready-made mappings, e.g. from a preset or a shared link. */
export function addMappings(list: Omit<Mapping, 'id'>[]) {
  modulation.setState((s) => ({ mappings: [...s.mappings, ...list.map((m) => ({ ...m, id: nextId++ }))] }))
}

export function setRange(id: number, patch: Partial<Pick<Mapping, 'min' | 'max'>>) {
  modulation.setState((s) => ({ mappings: s.mappings.map((m) => (m.id === id ? { ...m, ...patch } : m)) }))
}

/** Removes matching mappings and returns them, so the caller can restore the knobs' base values. */
export function unmap(match: (m: Mapping) => boolean): Mapping[] {
  const { mappings } = modulation.getState()
  const gone = mappings.filter(match)
  if (!gone.length) return gone
  gone.forEach((m) => {
    liveValues.delete(liveKey(m.targetUid, m.key))
    lastSent.delete(m.id)
  })
  modulation.setState({ mappings: mappings.filter((m) => !match(m)) })
  return gone
}

// --- engine: push modulator values into mapped params ---

const TICK_MS = 33
const lastSent = new Map<number, number>()

setInterval(() => {
  for (const m of modulation.getState().mappings) {
    const mod = getSlot(m.modUid)
    const target = getSlot(m.targetUid)
    // slots appear asynchronously after an add and vanish on removal: just skip
    if (!mod?.on || !mod.inst.modValue || !target) continue
    const spec = target.def.params.find((p): p is KnobSpec => p.type === 'knob' && p.key === m.key)
    if (!spec) continue
    const n = m.min + (m.max - m.min) * mod.inst.modValue()
    liveValues.set(liveKey(m.targetUid, m.key), n)
    if (Math.abs((lastSent.get(m.id) ?? -1) - n) < 1e-4) continue
    lastSent.set(m.id, n)
    target.inst.set(m.key, fromNorm(spec, n))
  }
}, TICK_MS)
