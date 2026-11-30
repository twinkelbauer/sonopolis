import type { ParamValue } from '../devices/types'
import type { Mapping } from '../modulation/mappings'
import type { RackDevice } from './Chain'
import * as graph from './graph'
import type { MixTrack } from './Mixer'
import type { Preset, PresetMapping } from './presets'

/**
 * Share links: the whole rack (tracks, devices, knob values, mixer, mappings, tempo) stored as a Preset,
 * JSON → base64url in the URL hash `#rack=…`. Opening the link loads it once audio has started.
 */
const HASH_KEY = 'rack'

const toBase64Url = (s: string) =>
  btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const fromBase64Url = (s: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))

/** Snapshot of the rack as a Preset. Only params that differ from their defaults are stored. */
export function snapshot(
  tracks: MixTrack[],
  master: MixTrack,
  chains: Record<string, RackDevice[]>,
  mappings: Mapping[],
  bpm: number,
): Preset {
  const where = new Map<number, [number, number]>()
  // ti = track index in the preset, -1 for the master
  const presetTrack = (t: MixTrack, ti: number) => ({
    name: t.name,
    volume: t.volume,
    pan: t.pan,
    muted: t.muted,
    solo: t.solo,
    devices: (chains[graph.trackChain(t.id)] ?? []).map((d, di) => {
      where.set(d.uid, [ti, di])
      const values: Record<string, ParamValue> = {}
      d.def.params.forEach((p) => {
        if (d.values[p.key] !== p.default) values[p.key] = d.values[p.key]
      })
      return { device: d.def.id, values, on: d.on }
    }),
  })
  const presetTracks = tracks.map(presetTrack)
  const presetMaster = presetTrack(master, -1)
  const presetMappings = mappings.flatMap((m): PresetMapping[] => {
    const mod = where.get(m.modUid)
    const target = where.get(m.targetUid)
    return mod && target ? [{ mod, target, key: m.key, min: m.min, max: m.max }] : []
  })
  return { name: 'Shared rack', bpm, tracks: presetTracks, master: presetMaster, mappings: presetMappings }
}

export function shareUrl(preset: Preset) {
  const url = new URL(window.location.href)
  url.hash = `${HASH_KEY}=${toBase64Url(JSON.stringify(preset))}`
  return url.toString()
}

/** Reads a shared rack from the URL hash (null if there is none or it can't be parsed). */
export function readSharedRack(): Preset | null {
  const value = new URLSearchParams(window.location.hash.slice(1)).get(HASH_KEY)
  if (!value) return null
  try {
    const preset = JSON.parse(fromBase64Url(value)) as Preset
    return Array.isArray(preset.tracks) && preset.tracks.length ? preset : null
  } catch (e) {
    console.error('[audio] could not read the shared rack from the link', e)
    return null
  }
}
