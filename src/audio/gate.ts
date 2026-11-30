import { focusGain } from '../core/listening'
import { getSignalById, type PhaseChange } from '../core/traffic'
import { MIN_SOUND_ZOOM, viewport } from '../core/viewport'

/**
 * Which traffic lights may sound (the "Gate" select on light-driven devices):
 *  - screen: the SCREEN_FOCUS (16) intersections nearest the center from MIN_SOUND_ZOOM up, louder toward
 *            the center. Each intersection is one voice: all its lights share a pitch and a switch plays
 *            one note. Signal Bells widens the listening focus to this, so the map highlights them too.
 *  - focus:  only the intersections nearest the map center (core/listening.ts), louder toward the center
 *  - zoom:   every visible light from MIN_SOUND_ZOOM up
 *  - cap 40: the old rule, silent above MAX_AUDIBLE visible lights
 */
export const GATES = ['screen', 'focus', 'zoom', 'cap 40'] as const

/** Max intersections that sound under the "screen" gate, so zoomed-out views don't flood. */
export const SCREEN_FOCUS = 16

/** Loudness 0..1 for a light under a gate; 0 = silent. */
export function gateGain(gate: string, id: string): number {
  const vp = viewport.getState()
  if (gate === 'focus' || gate === 'screen') return vp.zoom >= MIN_SOUND_ZOOM ? focusGain(id) : 0
  const open = gate === 'zoom' ? vp.zoom >= MIN_SOUND_ZOOM : vp.audible
  return open && vp.visibleIds.includes(id) ? 1 : 0
}

/** Id that picks a light's pitch: its signal group, so all lanes of a group share one note. */
export const voiceId = (id: string) => getSignalById(id)?.groupId ?? id

/** Voice id under a gate: "screen" clusters a whole intersection into one voice. */
export function voiceFor(gate: string, id: string) {
  if (gate !== 'screen') return voiceId(id)
  const s = getSignalById(id)
  return s?.intersectionId ?? s?.groupId ?? id
}

/**
 * One note per voice and phase within `windowMs` (lanes and groups that switch together play once).
 * Each device creates its own.
 */
export function createGateDeduper(windowMs = 2000): (gate: string, e: PhaseChange) => boolean {
  const last = new Map<string, number>()
  return (gate, e) => {
    const key = `${voiceFor(gate, e.id)}|${e.phase}`
    const now = performance.now()
    const t = last.get(key)
    last.set(key, now)
    if (last.size > 5000) last.clear()
    return t === undefined || now - t > windowMs
  }
}
