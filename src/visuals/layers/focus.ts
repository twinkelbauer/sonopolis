import { listening } from '../../core/listening'

/** True if a light is audible right now (or sound is off, then every light counts). Event effects use it so nothing flashes without a sound. */
export function heard(id: string): boolean {
  const { active, gains } = listening.getState()
  return !active || gains.has(id)
}
