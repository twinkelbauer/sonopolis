import type { ParamValue } from '../devices/types'

/** One device in a preset: its DeviceDef id plus the params that differ from the defaults. */
export interface PresetDevice {
  device: string
  values?: Record<string, ParamValue>
  /** Power switch (default on) */
  on?: boolean
}

export interface PresetTrack {
  name: string
  /** Mixer fader in dB (default 0) */
  volume?: number
  /** -1 (left) .. 1 (right), default 0 */
  pan?: number
  muted?: boolean
  solo?: boolean
  devices: PresetDevice[]
}

/** A modulator → knob mapping. Devices are addressed as [track index, device index]. */
export interface PresetMapping {
  mod: [number, number]
  target: [number, number]
  key: string
  min: number
  max: number
}

export interface Preset {
  name: string
  bpm: number
  tracks: PresetTrack[]
  mappings?: PresetMapping[]
}

const roomVerb = { device: 'reverb', values: { decay: 7, mix: 0.35 } }

/** Rack presets, offered in the tab bar. Loading one replaces all tracks and starts the clock. The first one loads on startup. */
export const PRESETS: Preset[] = [
  {
    // Default, loaded on page load: muffled under the splash, opens up when entering the map.
    name: 'Streetlight Symphony',
    bpm: 84,
    tracks: [
      {
        // Signal modulator first: switching activity on screen opens the pad's filter
        name: 'Pad',
        devices: [
          { device: 'signal', values: { source: 'lights: activity', smooth: 2 } },
          { device: 'voicing', values: { harmony: 'follow', octave: 3, spread: 'open', attack: 3, release: 2.5, bright: 1000, volume: -25 } },
          { device: 'reverb', values: { decay: 5, mix: 0.4 } },
        ],
      },
      {
        // share of green lights on screen makes the overtones shimmer faster
        name: 'Overtones',
        volume: -6,
        devices: [
          { device: 'signal', values: { source: 'lights: green', smooth: 3 } },
          { device: 'overtones', values: { pitch: 73.4, partials: 8, shimmer: 0.1, volume: -22 } },
        ],
      },
      {
        name: 'Lights',
        devices: [
          { device: 'signal-bells', values: { harmony: 'follow', gate: 'screen', decay: 1.1, index: 10, shine: 0.5, volume: -8 } },
          { device: 'delay', values: { mode: 'ping-pong', sync: '8n.', feedback: 0.22, mix: 0.18 } },
          { device: 'reverb', values: { decay: 3, mix: 0.3 } },
        ],
      },
      { name: 'Bass', devices: [{ device: 'signal-bass', values: { gate: 'screen', volume: -16 } }] },
    ],
    mappings: [
      { mod: [0, 0], target: [0, 1], key: 'bright', min: 0.35, max: 0.75 },
      { mod: [1, 0], target: [1, 1], key: 'shimmer', min: 0.3, max: 0.7 },
    ],
  },
  {
    // docs/planning/audio-harmony.md: pad, bells and bass all follow the map's harmony
    name: 'City harmony',
    bpm: 84,
    tracks: [
      {
        name: 'Pad',
        devices: [
          { device: 'voicing', values: { harmony: 'follow', octave: 3, spread: 'open', attack: 3, release: 4, bright: 1100, volume: -24 } },
          { device: 'reverb', values: { decay: 9, mix: 0.45 } },
        ],
      },
      {
        name: 'Lights',
        devices: [
          { device: 'signal-bells', values: { harmony: 'follow', decay: 1.6, volume: -14 } },
          { device: 'delay', values: { mode: 'ping-pong', sync: '4n.', feedback: 0.35, mix: 0.25 } },
          roomVerb,
        ],
      },
      { name: 'Bass', devices: [{ device: 'signal-bass', values: { volume: -14 } }] },
    ],
  },
  {
    // City harmony plus a beat and a pentatonic pulse
    name: 'City groove',
    bpm: 100,
    tracks: [
      {
        name: 'Pad',
        volume: -4,
        devices: [
          { device: 'voicing', values: { harmony: 'follow', octave: 3, spread: 'open', attack: 2, release: 3, bright: 900, volume: -26 } },
          roomVerb,
        ],
      },
      {
        name: 'Lights',
        devices: [
          { device: 'signal-bells', values: { harmony: 'follow', decay: 1, volume: -14 } },
          { device: 'delay', values: { mode: 'ping-pong', sync: '8n.', feedback: 0.3, mix: 0.2 } },
          roomVerb,
        ],
      },
      { name: 'Bass', devices: [{ device: 'signal-bass', values: { decay: 0.4, volume: -12 } }] },
      {
        name: 'Drums',
        volume: -6,
        devices: [
          {
            device: 'drum-kit-909',
            values: { bd: 'x.....x...x.....', cp: '....x.......x...', hh: '..x...x...x...xx', volume: -12 },
          },
        ],
      },
      {
        name: 'Pulse',
        devices: [
          {
            device: 'step-sequencer',
            values: { harmony: 'follow', pattern: 'x..x..x...x..x..', sound: 'pluck', mode: 'random', note: 74, prob: 0.6, decay: 0.18, volume: -22 },
          },
          { device: 'delay', values: { mode: 'ping-pong', sync: '8n', feedback: 0.4, mix: 0.35 } },
        ],
      },
    ],
  },
  {
    // Tassilo's ambient devices don't follow the harmony store yet, so everything sits in fixed D dorian.
    name: 'Ambient drift (fixed D)',
    bpm: 72,
    tracks: [
      { name: 'Drone', devices: [{ device: 'shruti', values: { root: 'D', octave: 2, interval: 'fifth', volume: -20 } }] },
      {
        name: 'Choir',
        devices: [
          { device: 'choir', values: { root: 'D', octave: 3, chord: 'fifth', volume: -14 } },
          { device: 'reverb', values: { decay: 10, mix: 0.5 } },
        ],
      },
      {
        name: 'Loops',
        devices: [
          { device: 'tape-loops', values: { root: 'D', scale: 'dorian', octave: 4, tone: 'glass', volume: -18 } },
          roomVerb,
        ],
      },
      {
        name: 'Lights',
        devices: [
          { device: 'signal-bells', values: { harmony: 'manual', scale: 'minor penta', octave: 5, decay: 2.5, volume: -16 } },
          { device: 'reverb', values: { decay: 10, mix: 0.5 } },
        ],
      },
    ],
  },
  {
    // Prototypes: instrument by light kind, drone by district (Bezirk) at the map center
    name: 'Kinds & districts',
    bpm: 90,
    tracks: [
      { name: 'District', devices: [{ device: 'district-drone', values: { volume: -18 } }, roomVerb] },
      {
        name: 'Plucks',
        devices: [
          { device: 'kind-plucks', values: { quantize: 'off', volume: -10 } },
          { device: 'delay', values: { mode: 'ping-pong', sync: '4n.', feedback: 0.3, mix: 0.2 } },
          roomVerb,
        ],
      },
    ],
  },
]
