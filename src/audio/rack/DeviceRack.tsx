import { useEffect, useState } from 'react'
import * as Tone from 'tone'
import { clock, setBpm, startClock } from '../clock'
import { getMasterInput } from '../engine'
import { DEVICES } from '../devices'
import type { DeviceDef, ParamValue } from '../devices/types'
import { addMappings, modulation, startLearn, unmap, useModulation, type Mapping } from '../modulation/mappings'
import { Chain, type RackDevice, type RackOps } from './Chain'
import { ClockControls } from './ClockControls'
import { createTaps } from './Displays'
import { MasterMeter } from './MasterMeter'
import * as graph from './graph'
import { isSilenced, Mixer, type MixTrack } from './Mixer'
import { PRESETS, type Preset } from './presets'
import { readSharedRack, shareUrl, snapshot } from './share'
import './rack.css'

type Chains = Record<string, RackDevice[]>
type View = 'devices' | 'mixer'

let nextUid = 1
let nextTrackId = 2
/** A rack from a share link (`#rack=…`), loaded once audio has started. Read once, so StrictMode can't load it twice. */
let sharedRack = readSharedRack()
/** The default preset loads once per page (guards StrictMode's double mount); a share link replaces it. */
let defaultLoaded = sharedRack !== null

const MIN_HEIGHT = 140
const HEIGHT_KEY = 'rack-height'
const maxHeight = () => Math.round(window.innerHeight * 0.85)
const clampHeight = (h: number) => Math.max(MIN_HEIGHT, Math.min(maxHeight(), h))

const newTrack = (id: number): MixTrack => ({ id, name: `Track ${id}`, muted: false, solo: false, volume: 0, pan: 0 })

/**
 * Ableton-style rack docked at the bottom, with two views opened from the buttons above it:
 *   - Devices: track tabs on top, the active track's device chain below
 *   - Mixer: one channel strip per track (volume, pan, mute, solo, meter) to balance the tracks
 * Audio wiring lives in graph.ts.
 */
export function DeviceRack() {
  const [tracks, setTracks] = useState<MixTrack[]>([newTrack(1)])
  const [chains, setChains] = useState<Chains>({ [graph.trackChain(1)]: [] })
  const [activeId, setActiveId] = useState(1)
  const [view, setView] = useState<View | null>(null)
  const learning = useModulation((s) => s.learning)
  const [height, setHeight] = useState(() => clampHeight(Number(localStorage.getItem(HEIGHT_KEY)) || 248))
  const [copied, setCopied] = useState(false)

  // Opened from a share link: rebuild that rack as soon as the enter click has started audio.
  useEffect(() => {
    const preset = sharedRack
    if (!preset) return
    sharedRack = null
    getMasterInput().then(() => loadPreset(preset))
  }, [])

  /** Put the whole rack into the URL, copy it and keep it in the address bar (so a reload restores it). */
  async function share() {
    const url = shareUrl(snapshot(tracks, chains, modulation.getState().mappings, clock.getState().bpm))
    history.replaceState(null, '', url)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (e) {
      console.error('[audio] could not copy the share link', e)
      prompt('Copy this link', url)
    }
  }

  useEffect(() => localStorage.setItem(HEIGHT_KEY, String(height)), [height])
  useEffect(() => {
    const onResize = () => setHeight(clampHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  /** Drag the top edge to resize the rack. */
  function startResize(e: React.PointerEvent) {
    e.preventDefault()
    const startY = e.clientY
    const startH = height
    const onMove = (ev: PointerEvent) => setHeight(clampHeight(startH + startY - ev.clientY))
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.classList.remove('rack-resizing')
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    document.body.classList.add('rack-resizing')
  }

  useEffect(() => {
    if (learning === null) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && startLearn(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [learning])

  const active = tracks.find((t) => t.id === activeId) ?? tracks[0]
  const activeChain = graph.trackChain(active.id)
  const countOf = (id: number) => chains[graph.trackChain(id)]?.length ?? 0
  const deviceCount = tracks.reduce((n, t) => n + countOf(t.id), 0)

  // Push mixer settings to the track strips. Solo on one track changes the others too, so always do all.
  useEffect(() => {
    tracks.forEach((t) =>
      graph.setStrip(graph.trackChain(t.id), { volume: t.volume, pan: t.pan, mute: isSilenced(t, tracks) }),
    )
  }, [tracks])

  const updateTrack = (id: number, patch: Partial<MixTrack>) =>
    setTracks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  const updateDevice = (uid: number, fn: (d: RackDevice) => RackDevice) =>
    setChains((cs) =>
      Object.fromEntries(Object.entries(cs).map(([k, ds]) => [k, ds.map((d) => (d.uid === uid ? fn(d) : d))])),
    )

  const findDevice = (uid: number) => Object.values(chains).flat().find((d) => d.uid === uid)

  /** Restores the rack value of knobs that were driven by these mappings. */
  function restore(gone: Mapping[]) {
    gone.forEach((m) => {
      const value = findDevice(m.targetUid)?.values[m.key]
      if (value !== undefined) graph.getSlot(m.targetUid)?.inst.set(m.key, value)
    })
  }

  /** Drops every mapping that touches one of these (removed) devices. */
  function unmapDevices(uids: number[]) {
    if (uids.includes(modulation.getState().learning ?? -1)) startLearn(null)
    restore(unmap((m) => uids.includes(m.modUid) || uids.includes(m.targetUid)))
  }

  /** Open the rack on `v`, or close it if `v` is already showing. */
  const toggleView = (v: View) => setView((cur) => (cur === v ? null : v))

  // --- tracks ---

  function addTrack() {
    const id = nextTrackId++
    const key = graph.trackChain(id)
    setTracks((ts) => [...ts, newTrack(id)])
    setChains((cs) => ({ ...cs, [key]: [] }))
    setActiveId(id)
    // create the strip right away so the mixer meter works before any device is added
    graph.ready(key).catch((e) => console.error(`[audio] failed to create channel strip for ${key}`, e))
  }

  function removeTrack(track: MixTrack) {
    if (tracks.length === 1) return
    const key = graph.trackChain(track.id)
    unmapDevices((chains[key] ?? []).map((d) => d.uid))
    graph.disposeTrack(key)
    setChains((cs) => Object.fromEntries(Object.entries(cs).filter(([k]) => k !== key)))
    const rest = tracks.filter((t) => t.id !== track.id)
    setTracks(rest)
    if (track.id === activeId) setActiveId(rest[0].id)
  }

  function renameTrack(track: MixTrack) {
    const name = prompt('Track name', track.name)?.trim()
    if (name) updateTrack(track.id, { name })
  }

  // --- devices ---

  async function add(chain: string, def: DeviceDef, overrides: Record<string, ParamValue> = {}) {
    const uid = nextUid++
    const values = { ...Object.fromEntries(def.params.map((p) => [p.key, p.default])), ...overrides }
    const taps = createTaps()
    setChains((cs) => ({ ...cs, [chain]: [...(cs[chain] ?? []), { uid, def, values, on: true, taps }] }))
    graph.appendToChain(chain, uid)
    try {
      await graph.ready(chain)
      graph.addSlot(chain, uid, def, values, taps)
    } catch (e) {
      console.error(`[audio] failed to add device "${def.name}" (uid ${uid}) to chain ${chain}`, { values }, e)
    }
    return uid
  }

  /** Replace every track with the preset's tracks, then start the clock at its tempo. */
  async function loadPreset(preset: Preset, { open = true } = {}) {
    startLearn(null)
    tracks.forEach((t) => {
      const key = graph.trackChain(t.id)
      unmapDevices((chains[key] ?? []).map((d) => d.uid))
      graph.disposeTrack(key)
    })
    const fresh = preset.tracks.map((pt) => ({
      ...newTrack(nextTrackId++),
      name: pt.name,
      volume: pt.volume ?? 0,
      pan: pt.pan ?? 0,
      muted: pt.muted ?? false,
      solo: pt.solo ?? false,
    }))
    setTracks(fresh)
    setChains(Object.fromEntries(fresh.map((t) => [graph.trackChain(t.id), []])))
    setActiveId(fresh[0].id)
    if (open) setView('devices')

    // uid of each preset device by [track][device], so mappings can find them
    const uids: (number | undefined)[][] = preset.tracks.map(() => [])
    // tempo first, so tempo-synced devices start at the preset's BPM
    setBpm(preset.bpm)
    for (const [i, pt] of preset.tracks.entries()) {
      for (const [j, pd] of pt.devices.entries()) {
        const def = DEVICES.find((d) => d.id === pd.device)
        if (!def) {
          console.warn(`[audio] preset "${preset.name}": unknown device "${pd.device}"`)
          continue
        }
        const unknown = Object.keys(pd.values ?? {}).filter((k) => !def.params.some((p) => p.key === k))
        if (unknown.length) console.warn(`[audio] preset "${preset.name}": ${def.name} has no param ${unknown.join(', ')}`)
        const uid = await add(graph.trackChain(fresh[i].id), def, pd.values)
        uids[i][j] = uid
        if (pd.on === false) {
          graph.setSlotOn(uid, false)
          updateDevice(uid, (d) => ({ ...d, on: false }))
        }
      }
    }

    addMappings(
      (preset.mappings ?? []).flatMap((m) => {
        const modUid = uids[m.mod[0]]?.[m.mod[1]]
        const targetUid = uids[m.target[0]]?.[m.target[1]]
        return modUid !== undefined && targetUid !== undefined
          ? [{ modUid, targetUid, key: m.key, min: m.min, max: m.max }]
          : []
      }),
    )

    // Before the first user gesture the context is suspended; the transport then starts once it resumes.
    Tone.start().catch((e) => console.error('[audio] Tone.start() failed', e))
    startClock()
  }

  useEffect(() => {
    if (defaultLoaded) return
    defaultLoaded = true
    loadPreset(PRESETS[0], { open: false })
  }, [])

  function setChain(chain: string, devices: RackDevice[]) {
    setChains((cs) => ({ ...cs, [chain]: devices }))
    graph.setOrder(
      chain,
      devices.map((d) => d.uid),
    )
  }

  const ops: RackOps = {
    chains,
    add,
    remove(chain, uid) {
      unmapDevices([uid])
      setChain(
        chain,
        (chains[chain] ?? []).filter((d) => d.uid !== uid),
      )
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
    unmap(id) {
      restore(unmap((m) => m.id === id))
    },
  }

  return (
    <div
      className={`rack ${view ? '' : 'rack-closed'} ${learning !== null ? 'rack-learning' : ''}`}
      style={{ '--rack-h': `${height}px` } as React.CSSProperties}
    >
      <div
        className="rack-resize"
        onPointerDown={startResize}
        onDoubleClick={() => setHeight(clampHeight(248))}
        title="Drag to resize, double-click to reset"
      />
      <div className="rack-toggles">
        <button className={`rack-toggle ${view === 'devices' ? 'active' : ''}`} onClick={() => toggleView('devices')}>
          {view === 'devices' ? '▾' : '▴'} Devices{deviceCount > 0 && ` (${deviceCount})`}
        </button>
        <button className={`rack-toggle ${view === 'mixer' ? 'active' : ''}`} onClick={() => toggleView('mixer')}>
          {view === 'mixer' ? '▾' : '▴'} Mixer
        </button>
      </div>

      <div className="rack-tabs">
        {tracks.map((t) => (
          <div
            key={t.id}
            className={`rack-tab ${t.id === active.id ? 'active' : ''} ${isSilenced(t, tracks) ? 'muted' : ''}`}
            onClick={() => {
              setActiveId(t.id)
              setView('devices')
            }}
            onDoubleClick={() => renameTrack(t)}
            title="Click to show its devices, double-click to rename"
          >
            <button
              className={`device-power ${t.muted ? '' : 'on'}`}
              title={t.muted ? 'Unmute track' : 'Mute track'}
              onClick={(e) => {
                e.stopPropagation()
                updateTrack(t.id, { muted: !t.muted })
              }}
            />
            <span>{t.name}</span>
            {countOf(t.id) > 0 && <span className="rack-tab-count">{countOf(t.id)}</span>}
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
        <select
          className="rack-preset"
          value=""
          title="Load a preset (replaces all tracks)"
          onChange={(e) => {
            const preset = PRESETS.find((p) => p.name === e.target.value)
            if (preset) loadPreset(preset)
          }}
        >
          <option value="">Preset…</option>
          {PRESETS.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          className="rack-share"
          title="Copy a link that reopens this rack: tracks, devices, knobs, mixer, mappings and tempo"
          onClick={share}
        >
          {copied ? 'Link copied ✓' : 'Share'}
        </button>
        <ClockControls />
        <MasterMeter />
      </div>

      {view === 'mixer' ? (
        <Mixer
          tracks={tracks}
          activeId={active.id}
          deviceCount={countOf}
          onChange={updateTrack}
          onOpen={(id) => {
            setActiveId(id)
            setView('devices')
          }}
        />
      ) : (
        // keyed by track so the add menu closes when switching tabs
        <div key={activeChain} className={`rack-chain ${isSilenced(active, tracks) ? 'track-muted' : ''}`}>
          <Chain chain={activeChain} ops={ops} kinds={['source', 'effect', 'modulator']} hint={`Add a device to ${active.name}`} />
        </div>
      )}
    </div>
  )
}
