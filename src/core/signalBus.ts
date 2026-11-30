import { useEffect, useState } from 'react'
import { SIGNAL_NAMES, type SignalName } from './signals'

/**
 * Tiny global signal bus.
 *  - data/   calls setSignal(name, 0..1)
 *  - audio/  and visuals/ call getSignal(name) every tick/frame (cheap)
 *  - ui/     can override signals for testing (debug panel)
 *
 * getSignal returns a SMOOTHED value (slew toward target), so jumpy data still feels ambient.
 */

type Listener = (name: SignalName, value: number) => void

const target = new Map<SignalName, number>()
const current = new Map<SignalName, number>()
const overrides = new Map<SignalName, number>()
const listeners = new Set<Listener>()

for (const n of SIGNAL_NAMES) {
  target.set(n, 0.5)
  current.set(n, 0.5)
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** Write a raw value (0..1). Used by data sources. */
export function setSignal(name: SignalName, value: number) {
  const v = clamp01(value)
  target.set(name, v)
  listeners.forEach((l) => l(name, v))
}

/** Force a value regardless of data (debug). Pass null to release. */
export function overrideSignal(name: SignalName, value: number | null) {
  if (value === null) overrides.delete(name)
  else overrides.set(name, clamp01(value))
}

/** Smoothed value 0..1. Safe to call every frame. */
export function getSignal(name: SignalName): number {
  return current.get(name) ?? 0
}

/** Unsmoothed latest value (ignores overrides). */
export function getRawSignal(name: SignalName): number {
  return target.get(name) ?? 0
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Smoothing loop: runs independently of rendering/audio.
const SMOOTHING = 0.03 // per 16ms step; lower = slower glide
setInterval(() => {
  for (const n of SIGNAL_NAMES) {
    const t = overrides.get(n) ?? target.get(n)!
    const c = current.get(n)!
    current.set(n, c + (t - c) * SMOOTHING)
  }
}, 16)

/** React hook: re-renders ~10x/s with the smoothed value. For UI only — in 3D use getSignal inside useFrame. */
export function useSignal(name: SignalName): number {
  const [v, setV] = useState(getSignal(name))
  useEffect(() => {
    const id = setInterval(() => setV(getSignal(name)), 100)
    return () => clearInterval(id)
  }, [name])
  return v
}
