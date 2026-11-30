import { useState } from 'react'
import * as Tone from 'tone'
import { DEVICES } from '../devices'
import type { DeviceDef, DeviceInstance, ParamValue } from '../devices/types'
import { getMasterInput } from '../engine'
import { Knob } from './Knob'
import './rack.css'

interface RackDevice {
  uid: number
  def: DeviceDef
  values: Record<string, ParamValue>
  on: boolean
}

/** Live audio side of each rack slot. Device → channel gain (on/off, fades) → master FX. */
const live = new Map<number, { inst: DeviceInstance; channel: Tone.Gain }>()
let nextUid = 1
const FADE = 0.08

/** Ableton-style device chain docked at the bottom. Starts empty; "+" adds devices from DEVICES. */
export function DeviceRack() {
  const [devices, setDevices] = useState<RackDevice[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [open, setOpen] = useState(false)

  async function add(def: DeviceDef) {
    setMenuOpen(false)
    const uid = nextUid++
    const values = Object.fromEntries(def.params.map((p) => [p.key, p.default]))
    setDevices((ds) => [...ds, { uid, def, values, on: true }])

    const master = await getMasterInput()
    const inst = def.create(values)
    const channel = new Tone.Gain(0)
    inst.output.connect(channel)
    channel.connect(master)
    channel.gain.rampTo(1, FADE)
    live.set(uid, { inst, channel })
  }

  function setParam(uid: number, key: string, value: ParamValue) {
    setDevices((ds) => ds.map((d) => (d.uid === uid ? { ...d, values: { ...d.values, [key]: value } } : d)))
    live.get(uid)?.inst.set(key, value)
  }

  function toggle(uid: number) {
    setDevices((ds) =>
      ds.map((d) => {
        if (d.uid !== uid) return d
        live.get(uid)?.channel.gain.rampTo(d.on ? 0 : 1, FADE)
        return { ...d, on: !d.on }
      }),
    )
  }

  function remove(uid: number) {
    setDevices((ds) => ds.filter((d) => d.uid !== uid))
    const slot = live.get(uid)
    if (!slot) return
    live.delete(uid)
    slot.channel.gain.rampTo(0, FADE)
    setTimeout(() => {
      slot.inst.dispose()
      slot.channel.dispose()
    }, FADE * 1000 + 100)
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
        {open ? '▾' : '▴'} Devices{devices.length > 0 && ` (${devices.length})`}
      </button>
      <div className="rack-chain">
        {devices.map((d) => (
          <div key={d.uid} className={`device ${d.on ? '' : 'device-off'}`}>
            <div className="device-header">
              <button
                className={`device-power ${d.on ? 'on' : ''}`}
                title={d.on ? 'Deactivate' : 'Activate'}
                onClick={() => toggle(d.uid)}
              />
              <span className="device-name">{d.def.name}</span>
              <button className="device-close" title="Remove" onClick={() => remove(d.uid)}>
                ×
              </button>
            </div>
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
          {devices.length === 0 && <span className="rack-hint">Add a device to start making sound</span>}
          {menuOpen && (
            <div className="rack-menu">
              {DEVICES.map((def) => (
                <button key={def.id} onClick={() => add(def)}>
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
