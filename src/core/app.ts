/**
 * App lifecycle events shared across areas.
 * `emitEnter()`: ui fires it when the splash starts its exit animation.
 * `onEnter(cb)`: anyone reacts (e.g. visuals zoom the map in). Returns an unsubscribe.
 */
type Listener = () => void

const enterListeners = new Set<Listener>()
let entered = false

export function emitEnter() {
  if (entered) return
  entered = true
  enterListeners.forEach((cb) => cb())
}

/** Fires immediately if the user already entered. */
export function onEnter(cb: Listener) {
  if (entered) cb()
  enterListeners.add(cb)
  return () => void enterListeners.delete(cb)
}
