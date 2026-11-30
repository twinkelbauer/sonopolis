import * as Tone from 'tone'
import type { DeviceDef, DeviceInstance, ParamValue } from '../devices/types'
import { getMasterInput } from '../engine'
import type { Taps } from './Displays'

/**
 * Live audio side of the rack, kept outside React so sound keeps running no matter what is shown.
 *
 * A chain is an ordered list of device slots wired left → right into a destination node:
 *   - track chains (`t<id>`) end in the track bus (mute) → master FX
 *   - mixer chains (`m<uid>.<n>`) end in a channel strip (volume, pan, mute) → the mixer device's output
 *
 * One slot:
 *   in ─┬─ bypass ───────────────┬─ out → next slot (or chain destination)
 *       └─ device.input → output ─ wet ┘
 * Sources and mixers have no input: their bypass stays open so upstream audio passes and they mix on top.
 * Effects crossfade wet ↔ bypass when switched on/off.
 */
export interface Slot {
  inst: DeviceInstance
  kind: DeviceDef['kind']
  in: Tone.Gain
  out: Tone.Gain
  wet: Tone.Gain
  bypass: Tone.Gain
  /** Scope/spectrum analysers, fed from the device's own (wet) output. */
  taps: Taps
}

interface Strip {
  channel: Tone.Channel
  meter: Tone.Meter
  mixer: number
}

export const FADE = 0.08

const slots = new Map<number, Slot>()
/** Device order per chain, mirrored from React state so async adds can relink correctly. */
const order = new Map<string, number[]>()
const dests = new Map<string, Tone.ToneAudioNode>()
const trackBuses = new Map<string, Tone.Gain>()
const strips = new Map<string, Strip>()

export const trackChain = (trackId: number) => `t${trackId}`
export const getSlot = (uid: number) => slots.get(uid)

/** Resolves once audio is running and the chain has somewhere to go. */
export async function ready(chain: string) {
  const master = await getMasterInput()
  if (chain.startsWith('t') && !trackBuses.has(chain)) {
    const bus = new Tone.Gain(1).connect(master)
    trackBuses.set(chain, bus)
    setDest(chain, bus)
  }
}

function setDest(chain: string, node: Tone.ToneAudioNode) {
  dests.set(chain, node)
  relink(chain)
}

/** Wire the chain's slots in order: out[i] → in[i+1], last → destination. */
function relink(chain: string) {
  const dest = dests.get(chain)
  if (!dest) return
  const list = (order.get(chain) ?? []).map((uid) => slots.get(uid)).filter((s): s is Slot => !!s)
  list.forEach((s, i) => {
    s.out.disconnect()
    s.out.connect(list[i + 1]?.in ?? dest)
  })
}

export function setOrder(chain: string, uids: number[]) {
  order.set(chain, uids)
  relink(chain)
}

export function appendToChain(chain: string, uid: number) {
  order.set(chain, [...(order.get(chain) ?? []), uid])
}

export function addSlot(chain: string, uid: number, def: DeviceDef, values: Record<string, ParamValue>, taps: Taps) {
  const inst = def.create(values)
  const slot: Slot = {
    inst,
    kind: def.kind,
    in: new Tone.Gain(1),
    out: new Tone.Gain(1),
    wet: new Tone.Gain(0),
    bypass: new Tone.Gain(1),
    taps,
  }
  slot.in.connect(slot.bypass)
  slot.bypass.connect(slot.out)
  if (inst.input) slot.in.connect(inst.input)
  inst.output.connect(slot.wet)
  slot.wet.connect(slot.out)
  slot.wet.fan(taps.wave, taps.fft)
  slots.set(uid, slot)
  setSlotOn(uid, true)
  relink(chain)
}

export function setSlotOn(uid: number, on: boolean) {
  const slot = slots.get(uid)
  if (!slot) return
  slot.wet.gain.rampTo(on ? 1 : 0, FADE)
  if (slot.kind === 'effect') slot.bypass.gain.rampTo(on ? 0 : 1, FADE)
}

/** Disposes a device. Mixers take their strips and everything in them along. */
export function disposeDevice(uid: number) {
  strips.forEach((s, key) => s.mixer === uid && removeStrip(key))
  const slot = slots.get(uid)
  if (!slot) return
  slots.delete(uid)
  slot.out.gain.rampTo(0, FADE)
  setTimeout(() => {
    slot.inst.dispose()
    ;[slot.in, slot.out, slot.wet, slot.bypass].forEach((n) => n.dispose())
    slot.taps.wave.dispose()
    slot.taps.fft.dispose()
  }, FADE * 1000 + 100)
}

function disposeChain(chain: string) {
  ;(order.get(chain) ?? []).forEach(disposeDevice)
  order.delete(chain)
  dests.delete(chain)
}

// --- tracks ---

export function setTrackMuted(chain: string, muted: boolean) {
  trackBuses.get(chain)?.gain.rampTo(muted ? 0 : 1, FADE)
}

export function disposeTrack(chain: string) {
  disposeChain(chain)
  const bus = trackBuses.get(chain)
  if (!bus) return
  trackBuses.delete(chain)
  setTimeout(() => bus.dispose(), FADE * 1000 + 200)
}

// --- mixer strips ---

/** Adds a channel strip to a mixer device. Its chain plays into the strip, the strip into the mixer's output. */
export async function createStrip(chain: string, mixerUid: number) {
  await getMasterInput() // the mixer's own slot is created once audio runs
  const mixer = slots.get(mixerUid)
  if (!mixer) return
  const channel = new Tone.Channel()
  const meter = new Tone.Meter({ normalRange: true, smoothing: 0.8 })
  channel.connect(mixer.inst.output)
  channel.connect(meter)
  strips.set(chain, { channel, meter, mixer: mixerUid })
  setDest(chain, channel)
}

export function setStrip(chain: string, p: { volume: number; pan: number; mute: boolean }) {
  const s = strips.get(chain)
  if (!s) return
  s.channel.volume.rampTo(p.volume <= -48 ? -100 : p.volume, 0.05)
  s.channel.pan.rampTo(p.pan, 0.05)
  s.channel.mute = p.mute
}

export function removeStrip(chain: string) {
  disposeChain(chain)
  const s = strips.get(chain)
  if (!s) return
  strips.delete(chain)
  s.channel.volume.rampTo(-100, FADE)
  setTimeout(() => {
    s.channel.dispose()
    s.meter.dispose()
  }, FADE * 1000 + 200)
}

/** Peak level of a strip, 0..1 amplitude. */
export function getStripLevel(chain: string) {
  const v = strips.get(chain)?.meter.getValue() ?? 0
  return Array.isArray(v) ? Math.max(...v) : v
}
