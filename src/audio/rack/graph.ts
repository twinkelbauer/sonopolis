import * as Tone from 'tone'
import type { DeviceDef, DeviceInstance, ParamValue } from '../devices/types'
import { getMasterInput, getMasterOutput } from '../engine'
import type { Taps } from './Displays'

/**
 * Live audio side of the rack, kept outside React so sound keeps running no matter what is shown.
 *
 * Per track (chain key `t<id>`): slot → slot → … → channel strip (volume, pan, mute, meter) → sum bus.
 * The master track (`t0`) is the same, except its chain is fed by the sum bus and its strip goes to the
 * speakers (through the engine's splash lowpass).
 *
 * One slot:
 *   in ─┬─ bypass ───────────────┬─ out → next slot (or the track's strip)
 *       └─ device.input → output ─ wet ┘
 * Sources have no input: their bypass stays open so upstream audio passes and they mix on top.
 * Effects crossfade wet ↔ bypass when switched on/off.
 */
export interface Slot {
  inst: DeviceInstance
  def: DeviceDef
  kind: DeviceDef['kind']
  /** Power switch state (a switched-off modulator stops driving its knobs). */
  on: boolean
  in: Tone.Gain
  out: Tone.Gain
  wet: Tone.Gain
  bypass: Tone.Gain
  /** Scope/spectrum analysers, fed from the device's own (wet) output. */
  taps: Taps
}

export interface StripParams {
  /** dB; at or below MIN_DB the track is silent. */
  volume: number
  /** -1 (left) .. 1 (right) */
  pan: number
  mute: boolean
}

export const FADE = 0.08
export const MIN_DB = -48

const slots = new Map<number, Slot>()
/** Device order per chain, mirrored from React state so async adds can relink correctly. */
const order = new Map<string, number[]>()
const strips = new Map<string, { channel: Tone.Channel; meter: Tone.Meter }>()
/** Latest mixer settings per track, also for tracks whose strip doesn't exist yet. */
const stripParams = new Map<string, StripParams>()

export const trackChain = (trackId: number) => `t${trackId}`
export const getSlot = (uid: number) => slots.get(uid)

/** The master track: always there, fed by every other track, in front of the speakers. */
export const MASTER_ID = 0
export const MASTER_CHAIN = trackChain(MASTER_ID)
/** The sum bus, once audio runs (the master chain's input). */
let sum: Tone.ToneAudioNode | null = null

/** Resolves once audio is running and the track's channel strip exists. */
export async function ready(chain: string) {
  // Nothing async after this line, so two callers (StrictMode's double effect) can't both pass the check.
  const [input, output] = await Promise.all([getMasterInput(), getMasterOutput()])
  sum = input
  if (strips.has(chain)) return
  const channel = new Tone.Channel().connect(chain === MASTER_CHAIN ? output : sum)
  const meter = new Tone.Meter({ normalRange: true, smoothing: 0.8 })
  channel.connect(meter)
  strips.set(chain, { channel, meter })
  applyStrip(chain)
  relink(chain)
}

/** Wire the chain's slots in order: out[i] → in[i+1], last → the track's strip. The master chain also gets the sum bus as input. */
function relink(chain: string) {
  const dest = strips.get(chain)?.channel
  if (!dest) return
  const list = (order.get(chain) ?? []).map((uid) => slots.get(uid)).filter((s): s is Slot => !!s)
  list.forEach((s, i) => {
    s.out.disconnect()
    s.out.connect(list[i + 1]?.in ?? dest)
  })
  if (chain === MASTER_CHAIN && sum) {
    sum.disconnect()
    sum.connect(list[0]?.in ?? dest)
  }
}

/** Gain reduction (dB, ≤ 0) of every dynamics device in a chain, for the master readout. */
export function getChainReduction(chain: string) {
  return (order.get(chain) ?? []).reduce((db, uid) => db + (slots.get(uid)?.inst.reduction?.() ?? 0), 0)
}

/** Remove every device from a chain but keep its strip (the master on a preset load). */
export function clearChain(chain: string) {
  ;(order.get(chain) ?? []).forEach(disposeDevice)
  order.set(chain, [])
  relink(chain)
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
    def,
    kind: def.kind,
    on: true,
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
  slot.on = on
  slot.wet.gain.rampTo(on ? 1 : 0, FADE)
  if (slot.kind === 'effect') slot.bypass.gain.rampTo(on ? 0 : 1, FADE)
}

export function disposeDevice(uid: number) {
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

// --- track strips (mixer) ---

export function setStrip(chain: string, p: StripParams) {
  stripParams.set(chain, p)
  applyStrip(chain)
}

function applyStrip(chain: string) {
  const s = strips.get(chain)
  const p = stripParams.get(chain)
  if (!s || !p) return
  s.channel.volume.rampTo(p.volume <= MIN_DB ? -100 : p.volume, 0.05)
  s.channel.pan.rampTo(p.pan, 0.05)
  s.channel.mute = p.mute
}

/** Peak level of a track, 0..1 amplitude. */
export function getStripLevel(chain: string) {
  const v = strips.get(chain)?.meter.getValue() ?? 0
  return Array.isArray(v) ? Math.max(...v) : v
}

export function disposeTrack(chain: string) {
  ;(order.get(chain) ?? []).forEach(disposeDevice)
  order.delete(chain)
  stripParams.delete(chain)
  const s = strips.get(chain)
  if (!s) return
  strips.delete(chain)
  s.channel.volume.rampTo(-100, FADE)
  setTimeout(() => {
    s.channel.dispose()
    s.meter.dispose()
  }, FADE * 1000 + 200)
}
