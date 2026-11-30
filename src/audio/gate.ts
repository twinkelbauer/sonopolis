import { focusGain } from '../core/listening'
import { getSignalById } from '../core/traffic'
import { MIN_SOUND_ZOOM, viewport } from '../core/viewport'

/**
 * Which traffic lights may sound (the "Gate" select on light-driven devices):
 *  - screen: every intersection on screen from MIN_SOUND_ZOOM up, louder toward the center. Devices with
 *            this gate widen the listening focus to SCREEN_FOCUS, so the map highlights all of them too.
 *  - focus:  only the intersections nearest the map center (core/listening.ts), louder toward the center
 *  - zoom:   every visible light from MIN_SOUND_ZOOM up
 *  - cap 40: the old rule, silent above MAX_AUDIBLE visible lights
 */
export const GATES = ['screen', 'focus', 'zoom', 'cap 40'] as const

/** Focus size that covers every intersection on screen. */
export const SCREEN_FOCUS = 10000

/** Loudness 0..1 for a light under a gate; 0 = silent. */
export function gateGain(gate: string, id: string): number {
  const vp = viewport.getState()
  if (gate === 'focus' || gate === 'screen') return vp.zoom >= MIN_SOUND_ZOOM ? focusGain(id) : 0
  const open = gate === 'zoom' ? vp.zoom >= MIN_SOUND_ZOOM : vp.audible
  return open && vp.visibleIds.includes(id) ? 1 : 0
}

/** Id that picks a light's pitch: its signal group, so all lanes of a group share one note. */
export const voiceId = (id: string) => getSignalById(id)?.groupId ?? id
