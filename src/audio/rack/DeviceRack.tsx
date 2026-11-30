import { useState } from 'react'
import type { DeviceDef, ParamValue } from '../devices/types'
import { Chain, type RackDevice, type RackOps, type Strip } from './Chain'
import { ClockControls } from './ClockControls'
import { createTaps } from './Displays'
import * as graph from './graph'
import './rack.css'

interface Track {
  id: number
  name: string
  muted: boolean
}

type Chains = Record<string, RackDevice[]>

let nextUid = 1
let nextTrackId = 2
let nextStripId = 1

const mapDevices = (cs: Chains, uid: number, fn: (d: RackDevice) => RackDevice): Chains =>
  Object.fromEntries(Object.entries(cs).map(([k, ds]) => [k, ds.map((d) => (d.uid === uid ? fn(d) : d))]))

const withoutKeys = (cs: Chains, drop: string[]): Chains =>
  Object.fromEntries(Object.entries(cs).filter(([k]) => !drop.includes(k)))

/** Mute every strip that is muted, or not soloed while another strip of the same mixer is. */
function applyStrips(strips: Strip[]) {
  const anySolo = strips.some((s) => s.solo)
  strips.forEach((s) => graph.setStrip(s.key, { volume: s.volume, pan: s.pan, mute: s.muted || (anySolo && !s.solo) }))
}

/**
 * Ableton-style rack docked at the bottom: track tabs on top, the active track's device chain below.
 * Every chain (a track's, or one inside a Mixer device) lives in `chains` under its key; audio wiring is in graph.ts.
 */
export function DeviceRack() {
  const [tracks, setTracks] = useState<Track[]>([{ id: 1, name: 'Track 1', muted: false }])
  const [chains, setChains] = useState<Chains>({ [graph.trackChain(1)]: [] })
  const [activeId, setActiveId] = useState(1)
  const [open, setOpen] = useState(false)

  const active = tracks.find((t) => t.id === activeId) ?? tracks[0]
  const activeChain = graph.trackChain(active.id)
  const deviceCount = Object.values(chains).reduce((n, ds) => n + ds.filter((d) => d.def.kind !== 'mixer').length, 0)

  const updateTrack = (id: number, fn: (t: Track) => Track) => setTracks((ts) => ts.map((t) => (t.id === id ? fn(t) : t)))
  const updateDevice = (uid: number, fn: (d: RackDevice) => RackDevice) => setChains((cs) => mapDevices(cs, uid, fn))
  const findDevice = (uid: number) => Object.values(chains).flat().find((d) => d.uid === uid)
  /** Chain keys owned by mixers among these devices (dropped from state together with them). */
  const stripKeys = (devices: RackDevice[]) => devices.flatMap((d) => d.strips?.map((s) => s.key) ?? [])

  // --- tracks ---

  function addTrack() {
    const id = nextTrackId++
    setTracks((ts) => [...ts, { id, name: `Track ${id}`, muted: false }])
    setChains((cs) => ({ ...cs, [graph.trackChain(id)]: [] }))
    setActiveId(id)
  }

  function removeTrack(track: Track) {
    if (tracks.length === 1) return
    const key = graph.trackChain(track.id)
    graph.disposeTrack(key)
    const drop = [key, ...stripKeys(chains[key] ?? [])]
    setChains((cs) => withoutKeys(cs, drop))
    const rest = tracks.filter((t) => t.id !== track.id)
    setTracks(rest)
    if (track.id === activeId) setActiveId(rest[0].id)
  }

  function toggleMute(track: Track) {
    graph.setTrackMuted(graph.trackChain(track.id), !track.muted)
    updateTrack(track.id, (t) => ({ ...t, muted: !t.muted }))
  }

  function renameTrack(track: Track) {
    const name = prompt('Track name', track.name)?.trim()
    if (name) updateTrack(track.id, (t) => ({ ...t, name }))
  }

  // --- devices and mixer strips ---

  async function add(chain: string, def: DeviceDef) {
    const uid = nextUid++
    const values = Object.fromEntries(def.params.map((p) => [p.key, p.default]))
    const taps = createTaps()
    const device: RackDevice = { uid, def, values, on: true, taps, ...(def.kind === 'mixer' && { strips: [] }) }
    setChains((cs) => ({ ...cs, [chain]: [...(cs[chain] ?? []), device] }))
    graph.appendToChain(chain, uid)
    try {
      await graph.ready(chain)
      graph.addSlot(chain, uid, def, values, taps)
    } catch (e) {
      console.error(`[audio] failed to add device "${def.name}" (uid ${uid}) to chain ${chain}`, { values }, e)
    }
  }

  function setChain(chain: string, devices: RackDevice[]) {
    setChains((cs) => ({ ...cs, [chain]: devices }))
    graph.setOrder(
      chain,
      devices.map((d) => d.uid),
    )
  }

  function updateStrips(mixerUid: number, fn: (strips: Strip[]) => Strip[], select?: (prev?: string) => string | undefined) {
    const mixer = findDevice(mixerUid)
    if (!mixer) return
    const strips = fn(mixer.strips ?? [])
    const selected = select ? select(mixer.selected) : mixer.selected
    updateDevice(mixerUid, (d) => ({ ...d, strips, selected }))
    applyStrips(strips)
    return strips
  }

  const ops: RackOps = {
    chains,
    add,

    remove(chain, uid) {
      const devices = chains[chain] ?? []
      setChain(
        chain,
        devices.filter((d) => d.uid !== uid),
      )
      const drop = stripKeys(devices.filter((d) => d.uid === uid))
      if (drop.length) setChains((cs) => withoutKeys(cs, drop))
      graph.disposeDevice(uid)
    },

    /** Swap a device with its left (-1) or right (+1) neighbour. */
    move(chain, index, dir) {
      const devices = [...(chains[chain] ?? [])]
      const j = index + dir
      if (j < 0 || j >= devices.length) return
      ;[devices[index], devices[j]] = [devices[j], devices[index]]
      setChain(chain, devices)
    },

    toggle(d) {
      graph.setSlotOn(d.uid, !d.on)
      updateDevice(d.uid, (x) => ({ ...x, on: !x.on }))
    },

    setParam(uid, key, value: ParamValue) {
      updateDevice(uid, (d) => ({ ...d, values: { ...d.values, [key]: value } }))
      graph.getSlot(uid)?.inst.set(key, value)
    },

    /** New parallel chain in a mixer, starting with the given source. */
    addStrip(mixerUid, source) {
      const key = `m${mixerUid}.${nextStripId++}`
      const strip: Strip = { key, name: source.name, volume: 0, pan: 0, muted: false, solo: false }
      setChains((cs) => ({ ...cs, [key]: [] }))
      graph.createStrip(key, mixerUid)
      updateStrips(
        mixerUid,
        (ss) => [...ss, strip],
        () => key,
      )
      add(key, source)
    },

    removeStrip(mixerUid, key) {
      graph.removeStrip(key)
      setChains((cs) => withoutKeys(cs, [key]))
      const rest = (findDevice(mixerUid)?.strips ?? []).filter((s) => s.key !== key)
      updateStrips(
        mixerUid,
        () => rest,
        (prev) => (prev === key ? rest[0]?.key : prev),
      )
    },

    setStrip(mixerUid, key, patch) {
      updateStrips(mixerUid, (ss) => ss.map((s) => (s.key === key ? { ...s, ...patch } : s)))
    },

    selectStrip(mixerUid, key) {
      updateDevice(mixerUid, (d) => ({ ...d, selected: key }))
    },
  }

  return (
    <div className={`rack ${open ? '' : 'rack-closed'}`}>
      <button className="rack-toggle" onClick={() => setOpen((o) => !o)}>
        {open ? '▾' : '▴'} Devices{deviceCount > 0 && ` (${deviceCount})`}
      </button>

      <div className="rack-tabs">
        {tracks.map((t) => {
          const count = chains[graph.trackChain(t.id)]?.length ?? 0
          return (
            <div
              key={t.id}
              className={`rack-tab ${t.id === active.id ? 'active' : ''} ${t.muted ? 'muted' : ''}`}
              onClick={() => setActiveId(t.id)}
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
              {count > 0 && <span className="rack-tab-count">{count}</span>}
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
          )
        })}
        <button className="rack-tab rack-tab-add" title="Add track" onClick={addTrack}>
          +
        </button>
        <ClockControls />
      </div>

      {/* keyed by track so the add menu closes when switching tabs */}
      <div key={activeChain} className={`rack-chain ${active.muted ? 'track-muted' : ''}`}>
        <Chain chain={activeChain} ops={ops} kinds={['source', 'effect', 'mixer']} hint={`Add a device to ${active.name}`} />
      </div>
    </div>
  )
}
