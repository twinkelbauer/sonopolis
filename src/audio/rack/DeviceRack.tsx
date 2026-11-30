import { useState } from 'react'
import * as Tone from 'tone'
import { DEVICES } from '../devices'
import type { DeviceDef, DeviceInstance, ParamValue } from '../devices/types'
import { getMasterInput } from '../engine'
import { ClockControls } from './ClockControls'
import { Displays, createTaps, type Taps } from './Displays'
import { Knob } from './Knob'
import { StepGrid } from './StepGrid'
import './rack.css'

interface RackDevice {
  uid: number
  def: DeviceDef
  values: Record<string, ParamValue>
  on: boolean
  taps: Taps
}

interface Track {
  id: number
  name: string
  devices: RackDevice[]
  muted: boolean
}

/**
 * One device in a track's serial chain:
 *   in ─┬─ bypass ───────────────┬─ out → next slot (or track bus)
 *       └─ device.input → output ─ wet ┘
 * Sources have no input; their bypass stays open so upstream audio passes and the source mixes on top.
 * Effects crossfade wet ↔ bypass when switched on/off.
 */
interface Slot {
  inst: DeviceInstance
  kind: DeviceDef['kind']
  in: Tone.Gain
  out: Tone.Gain
  wet: Tone.Gain
  bypass: Tone.Gain
  /** Scope/spectrum analysers, fed from the device's own (wet) output. */
  taps: Taps
}

/**
 * Live audio side. Per track: slot → slot → … → track bus (mute) → master FX.
 * Kept outside React so sound keeps running no matter which tab is shown.
 */
const liveDevices = new Map<number, Slot>()
/** Device order per track, mirrored from React state so async adds can relink correctly. */
const chainOrder = new Map<number, number[]>()
const trackBuses = new Map<number, Tone.Gain>()
let nextUid = 1
let nextTrackId = 2
const FADE = 0.08
const MENU_GROUPS = [
  { kind: 'source', label: 'Sources' },
  { kind: 'effect', label: 'Effects' },
] as const

async function getBus(trackId: number) {
  const master = await getMasterInput()
  let bus = trackBuses.get(trackId)
  if (!bus) {
    bus = new Tone.Gain(1).connect(master)
    trackBuses.set(trackId, bus)
  }
  return bus
}

function createSlot(def: DeviceDef, values: Record<string, ParamValue>, taps: Taps): Slot {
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
  setSlotOn(slot, true)
  return slot
}

function setSlotOn(slot: Slot, on: boolean) {
  slot.wet.gain.rampTo(on ? 1 : 0, FADE)
  if (slot.kind === 'effect') slot.bypass.gain.rampTo(on ? 0 : 1, FADE)
}

/** Wire the track's slots in order: out[i] → in[i+1], last → track bus. */
function relink(trackId: number) {
  const bus = trackBuses.get(trackId)
  if (!bus) return
  const slots = (chainOrder.get(trackId) ?? []).map((uid) => liveDevices.get(uid)).filter((s): s is Slot => !!s)
  slots.forEach((s, i) => {
    s.out.disconnect()
    s.out.connect(slots[i + 1]?.in ?? bus)
  })
}

function setOrder(trackId: number, uids: number[]) {
  chainOrder.set(trackId, uids)
  relink(trackId)
}

function disposeDevice(uid: number) {
  const slot = liveDevices.get(uid)
  if (!slot) return
  liveDevices.delete(uid)
  slot.out.gain.rampTo(0, FADE)
  setTimeout(() => {
    slot.inst.dispose()
    ;[slot.in, slot.out, slot.wet, slot.bypass].forEach((n) => n.dispose())
    slot.taps.wave.dispose()
    slot.taps.fft.dispose()
  }, FADE * 1000 + 100)
}

/** Ableton-style rack docked at the bottom: track tabs on top, the active track's device chain below. */
export function DeviceRack() {
  const [tracks, setTracks] = useState<Track[]>([{ id: 1, name: 'Track 1', devices: [], muted: false }])
  const [activeId, setActiveId] = useState(1)
  const [menuOpen, setMenuOpen] = useState(false)
  const [open, setOpen] = useState(false)

  const active = tracks.find((t) => t.id === activeId) ?? tracks[0]
  const deviceCount = tracks.reduce((n, t) => n + t.devices.length, 0)

  const updateTrack = (id: number, fn: (t: Track) => Track) => setTracks((ts) => ts.map((t) => (t.id === id ? fn(t) : t)))
  const updateDevice = (uid: number, fn: (d: RackDevice) => RackDevice) =>
    setTracks((ts) => ts.map((t) => ({ ...t, devices: t.devices.map((d) => (d.uid === uid ? fn(d) : d)) })))

  // --- tracks ---

  function addTrack() {
    const id = nextTrackId++
    setTracks((ts) => [...ts, { id, name: `Track ${id}`, devices: [], muted: false }])
    setActiveId(id)
    setMenuOpen(false)
  }

  function removeTrack(track: Track) {
    if (tracks.length === 1) return
    track.devices.forEach((d) => disposeDevice(d.uid))
    chainOrder.delete(track.id)
    const bus = trackBuses.get(track.id)
    if (bus) {
      trackBuses.delete(track.id)
      setTimeout(() => bus.dispose(), FADE * 1000 + 200)
    }
    const rest = tracks.filter((t) => t.id !== track.id)
    setTracks(rest)
    if (track.id === activeId) setActiveId(rest[0].id)
  }

  function toggleMute(track: Track) {
    trackBuses.get(track.id)?.gain.rampTo(track.muted ? 1 : 0, FADE)
    updateTrack(track.id, (t) => ({ ...t, muted: !t.muted }))
  }

  function renameTrack(track: Track) {
    const name = prompt('Track name', track.name)?.trim()
    if (name) updateTrack(track.id, (t) => ({ ...t, name }))
  }

  // --- devices ---

  async function addDevice(def: DeviceDef) {
    setMenuOpen(false)
    const uid = nextUid++
    const trackId = active.id
    const values = Object.fromEntries(def.params.map((p) => [p.key, p.default]))
    const taps = createTaps()
    updateTrack(trackId, (t) => ({ ...t, devices: [...t.devices, { uid, def, values, on: true, taps }] }))
    chainOrder.set(trackId, [...(chainOrder.get(trackId) ?? []), uid])

    await getBus(trackId)
    liveDevices.set(uid, createSlot(def, values, taps))
    relink(trackId)
  }

  function setParam(uid: number, key: string, value: ParamValue) {
    updateDevice(uid, (d) => ({ ...d, values: { ...d.values, [key]: value } }))
    liveDevices.get(uid)?.inst.set(key, value)
  }

  function toggleDevice(d: RackDevice) {
    const slot = liveDevices.get(d.uid)
    if (slot) setSlotOn(slot, !d.on)
    updateDevice(d.uid, (x) => ({ ...x, on: !x.on }))
  }

  function removeDevice(uid: number) {
    const devices = active.devices.filter((d) => d.uid !== uid)
    updateTrack(active.id, (t) => ({ ...t, devices }))
    setOrder(
      active.id,
      devices.map((d) => d.uid),
    )
    disposeDevice(uid)
  }

  /** Swap a device with its left (-1) or right (+1) neighbour. */
  function moveDevice(index: number, dir: -1 | 1) {
    const j = index + dir
    if (j < 0 || j >= active.devices.length) return
    const devices = [...active.devices]
    ;[devices[index], devices[j]] = [devices[j], devices[index]]
    updateTrack(active.id, (t) => ({ ...t, devices }))
    setOrder(
      active.id,
      devices.map((d) => d.uid),
    )
  }

  return (
    <div className={`rack ${open ? '' : 'rack-closed'}`}>
      <button
        className="rack-toggle"
        onClick={() => {
          setOpen((o) => !o)
          setMenuOpen(false)
        }}
      >
        {open ? '▾' : '▴'} Devices{deviceCount > 0 && ` (${deviceCount})`}
      </button>

      <div className="rack-tabs">
        {tracks.map((t) => (
          <div
            key={t.id}
            className={`rack-tab ${t.id === active.id ? 'active' : ''} ${t.muted ? 'muted' : ''}`}
            onClick={() => {
              setActiveId(t.id)
              setMenuOpen(false)
            }}
            onDoubleClick={() => renameTrack(t)}
            title="Click to show, double-click to rename"
          >
            <button
              className={`device-power ${t.muted ? '' : 'on'}`}
              title={t.muted ? 'Unmute track' : 'Mute track'}
              onClick={(e) => {
                e.stopPropagation()
                toggleMute(t)
              }}
            />
            <span>{t.name}</span>
            {t.devices.length > 0 && <span className="rack-tab-count">{t.devices.length}</span>}
            {tracks.length > 1 && (
              <button
                className="device-close"
                title="Remove track"
                onClick={(e) => {
                  e.stopPropagation()
                  removeTrack(t)
                }}
              >
                ×
              </button>
            )}
          </div>
        ))}
        <button className="rack-tab rack-tab-add" title="Add track" onClick={addTrack}>
          +
        </button>
        <ClockControls />
      </div>

      <div className={`rack-chain ${active.muted ? 'track-muted' : ''}`}>
        {active.devices.map((d, i) => (
          <div key={d.uid} className={`device device-${d.def.kind} ${d.on ? '' : 'device-off'}`}>
            <div className="device-header">
              <button
                className={`device-power ${d.on ? 'on' : ''}`}
                title={d.on ? 'Deactivate' : 'Activate'}
                onClick={() => toggleDevice(d)}
              />
              <span className="device-name">{d.def.name}</span>
              <button className="device-move" title="Move left" disabled={i === 0} onClick={() => moveDevice(i, -1)}>
                ◀
              </button>
              <button
                className="device-move"
                title="Move right"
                disabled={i === active.devices.length - 1}
                onClick={() => moveDevice(i, 1)}
              >
                ▶
              </button>
              <button className="device-close" title="Remove" onClick={() => removeDevice(d.uid)}>
                ×
              </button>
            </div>
            <Displays specs={d.def.displays} values={d.values} taps={d.taps} />
            {d.def.params.map(
              (p) =>
                p.type === 'steps' && (
                  <div key={p.key} className="device-steps">
                    <StepGrid
                      value={d.values[p.key] as string}
                      onChange={(v) => setParam(d.uid, p.key, v)}
                      position={() => liveDevices.get(d.uid)?.inst.currentStep?.() ?? -1}
                    />
                  </div>
                ),
            )}
            <div className="device-body">
              {d.def.params.map((p) =>
                p.type === 'steps' ? null : p.type === 'knob' ? (
                  <Knob key={p.key} spec={p} value={d.values[p.key] as number} onChange={(v) => setParam(d.uid, p.key, v)} />
                ) : (
                  <label key={p.key} className="chooser">
                    <span className="knob-label">{p.label}</span>
                    <select value={d.values[p.key] as string} onChange={(e) => setParam(d.uid, p.key, e.target.value)}>
                      {p.options.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                ),
              )}
            </div>
          </div>
        ))}

        <div className="rack-add-wrap">
          <button className="rack-add" title="Add device" onClick={() => setMenuOpen((o) => !o)}>
            +
          </button>
          {active.devices.length === 0 && <span className="rack-hint">Add a device to {active.name}</span>}
          {menuOpen && (
            <div className="rack-menu">
              {MENU_GROUPS.map((g) => (
                <div key={g.kind} className="rack-menu-group">
                  <div className="rack-menu-heading">{g.label}</div>
                  {DEVICES.filter((def) => def.kind === g.kind).map((def) => (
                    <button key={def.id} onClick={() => addDevice(def)}>
                      <b>{def.name}</b>
                      <span>{def.description}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
