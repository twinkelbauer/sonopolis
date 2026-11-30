/** Zoom range where the three.js close-up glow takes over from the deck.gl signal sprites. */
export const CLOSE_UP_START = 15.5
export const CLOSE_UP_END = 16.5

/** 0 below CLOSE_UP_START, 1 above CLOSE_UP_END, smooth in between. */
export function closeUpMix(zoom: number): number {
  const t = Math.min(1, Math.max(0, (zoom - CLOSE_UP_START) / (CLOSE_UP_END - CLOSE_UP_START)))
  return t * t * (3 - 2 * t)
}
