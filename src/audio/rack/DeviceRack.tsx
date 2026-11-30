import { useState } from 'react'
import * as Tone from 'tone'
import { DEVICES } from '../devices'
import type { DeviceDef, DeviceInstance, ParamValue } from '../devices/types'
import { getMasterInput } from '../engine'
import { Displays, createTaps, type Taps } from './Displays'
import { Knob } from './Knob'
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
 * Live audio side. Device → channel gain (on/off, fades) → track bus (mute) → master FX.
 * Kept outside React so sound keeps running no matter which tab is shown.
 */
const liveDevices = new Map<number, { inst: DeviceInstance; channel: Tone.Gain; taps: Taps }>()
const trackBuses = new Map<number, Tone.Gain>()
let nextUid = 1
let nextTrackId = 2
const FADE = 0.08

async function getBus(trackId: number) {
  const master = await getMasterInput()
  let bus = trackBuses.get(trackId)
  if (!bus) {
    bus = new Tone.Gain(1).connect(master)
    trackBuses.set(trackId, bus)
  }
  return bus
}

function disposeDevice(uid: number) {
  const slot = liveDevices.get(uid)
  if (!slot) return
  liveDevices.delete(uid)
  slot.channel.gain.rampTo(0, FADE)
  setTimeout(() => {
    slot.inst.dispose()
    slot.channel.dispose()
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

    const bus = await getBus(trackId)
    const inst = def.create(values)
    const channel = new Tone.Gain(0)
    inst.output.connect(channel)
    channel.connect(bus)
    channel.fan(taps.wave, taps.fft)
    channel.gain.rampTo(1, FADE)
    liveDevices.set(uid, { inst, channel, taps })
  }

  function setParam(uid: number, key: string, value: ParamValue) {
    updateDevice(uid, (d) => ({ ...d, values: { ...d.values, [key]: value } }))
    liveDevices.get(uid)?.inst.set(key, value)
  }

  function toggleDevice(d: RackDevice) {
    liveDevices.get(d.uid)?.channel.gain.rampTo(d.on ? 0 : 1, FADE)
    updateDevice(d.uid, (x) => ({ ...x, on: !x.on }))
  }

  function removeDevice(uid: number) {
    updateTrack(active.id, (t) => ({ ...t, devices: t.devices.filter((d) => d.uid !== uid) }))
    disposeDevice(uid)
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
      </div>

      <div className={`rack-chain ${active.muted ? 'track-muted' : ''}`}>
        {active.devices.map((d) => (
          <div key={d.uid} className={`device ${d.on ? '' : 'device-off'}`}>
            <div className="device-header">
              <button
                className={`device-power ${d.on ? 'on' : ''}`}
                title={d.on ? 'Deactivate' : 'Activate'}
                onClick={() => toggleDevice(d)}
              />
              <span className="device-name">{d.def.name}</span>
              <button className="device-close" title="Remove" onClick={() => removeDevice(d.uid)}>
                ×
              </button>
            </div>
            <Displays specs={d.def.displays} values={d.values} taps={d.taps} />
            <div className="device-body">
              {d.def.params.map((p) =>
                p.type === 'knob' ? (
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
              {DEVICES.map((def) => (
                <button key={def.id} onClick={() => addDevice(def)}>
                  <b>{def.name}</b>
                  <span>{def.description}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
