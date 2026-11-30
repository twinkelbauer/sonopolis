import * as Tone from 'tone'
import { onEnter } from '../core/app'
import { startClock } from './clock'
import { VOICES } from './voices'

let building: Promise<void> | null = null

/** Splash muffle: everything passes a lowpass that opens when the user enters the map. */
const SPLASH_CUTOFF = 380
const OPEN_CUTOFF = 20000
const OPEN_SECONDS = 2.5
let splashFilter: Tone.Filter | null = null

let resolveMaster!: (node: Tone.ToneAudioNode) => void
const masterInput = new Promise<Tone.ToneAudioNode>((r) => (resolveMaster = r))
let resolveMasterOutput!: (node: Tone.ToneAudioNode) => void
const masterOutput = new Promise<Tone.ToneAudioNode>((r) => (resolveMasterOutput = r))

/** Sum bus of all track strips, the input of the master track's chain. Resolves once startAudio() has run. */
export const getMasterInput = () => masterInput
/** Where the master track's strip connects: the splash lowpass in front of the speakers. */
export const getMasterOutput = () => masterOutput

/**
 * Build the audio graph right away (page load) and resume the context. Browsers keep the context
 * suspended until the first user gesture, so a one-time listener resumes it on the first click or key.
 * Safe to call again from a gesture (the enter button): it only resumes.
 */
export async function startAudio() {
  armUnlock()
  if (!building) {
    building = build().catch((e) => {
      building = null // allow retry
      throw e
    })
  }
  await building
  if (Tone.getContext().state !== 'running') await resume()
}

async function resume() {
  try {
    await Tone.start()
  } catch (e) {
    console.error('[audio] Tone.start() failed', e)
    throw e
  }
}

let unlockArmed = false
function armUnlock() {
  if (unlockArmed) return
  unlockArmed = true
  const unlock = () => {
    if (Tone.getContext().state === 'running') return cleanup()
    resume().then(cleanup, () => {})
  }
  const events = ['pointerdown', 'keydown', 'touchstart'] as const
  const cleanup = () => events.forEach((ev) => window.removeEventListener(ev, unlock, true))
  events.forEach((ev) => window.addEventListener(ev, unlock, true))
}

async function build() {
  // sum bus → master track chain (devices and strip, wired by rack/graph.ts) → splash lowpass → speakers.
  // Until the rack's master strip exists, the sum feeds the splash lowpass directly.
  const sum = new Tone.Gain(1)
  splashFilter = new Tone.Filter({ type: 'lowpass', frequency: SPLASH_CUTOFF, Q: 0.5, rolloff: -24 })
  sum.chain(splashFilter, Tone.getDestination())
  onEnter(() => splashFilter?.frequency.exponentialRampTo(OPEN_CUTOFF, OPEN_SECONDS))
  resolveMaster(sum)
  resolveMasterOutput(splashFilter)

  const voices = await Promise.all(
    VOICES.map((make, i) =>
      make().catch((e) => {
        console.error(`[audio] voice #${i} (${make.name || 'anonymous'}) failed to build`, e)
        throw e
      }),
    ),
  )
  voices.forEach((v) => v.output.connect(sum))

  // Control loop: push signal values into audio params ~20x/s.
  if (voices.length) setInterval(() => voices.forEach((v) => v.update()), 50)

  startClock()
  console.info('[audio] started')
}
