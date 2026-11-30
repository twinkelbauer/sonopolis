/**
 * Voice allocation with stealing, no audio code (shared by the Tone voice pool and the Faust devices).
 * A free voice is one whose hold time has passed; the one silent longest is picked first so its tail
 * is most decayed. If every voice is busy, the one that started longest ago is stolen. Nothing is
 * ever dropped, unlike Tone's PolySynth.
 */
export interface Allocator {
  /** Pick a voice for a note at `time` (audio seconds) that keeps it busy for `hold` seconds. */
  alloc(time: number, hold: number): number
  /** Voices still inside their hold at `time`. */
  active(time: number): number
}

export function createAllocator(n: number): Allocator {
  const started = new Float64Array(n).fill(-Infinity)
  const busyUntil = new Float64Array(n).fill(-Infinity)
  return {
    alloc(time, hold) {
      let pick = -1
      let best = Infinity
      for (let i = 0; i < n; i++) {
        if (busyUntil[i] <= time && busyUntil[i] < best) {
          best = busyUntil[i]
          pick = i
        }
      }
      if (pick < 0) {
        for (let i = 0; i < n; i++) {
          if (started[i] < best) {
            best = started[i]
            pick = i
          }
        }
      }
      started[pick] = time
      busyUntil[pick] = time + hold
      return pick
    },
    active(time) {
      let count = 0
      for (let i = 0; i < n; i++) if (busyUntil[i] > time) count++
      return count
    },
  }
}
