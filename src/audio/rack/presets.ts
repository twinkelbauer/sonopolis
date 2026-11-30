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

/** A modulator → knob mapping. Devices are addressed as [track index, device index]; track index -1 is the master. */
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
  /** The master track's effects and fader. Without it the master gets DEFAULT_MASTER. */
  master?: PresetTrack
  mappings?: PresetMapping[]
}

/** Master chain when a preset doesn't name one: just the safety net. Drums and plucks stay dry. */
export const DEFAULT_MASTER: PresetDevice[] = [{ device: 'dynamics' }]

const roomVerb = { device: 'reverb', values: { decay: 7, mix: 0.35 } }
/** A master for the ambient presets: a short glue reverb before the dynamics. */
const glueMaster: PresetTrack = {
  name: 'Master',
  devices: [{ device: 'reverb', values: { decay: 3.5, mix: 0.22 } }, ...DEFAULT_MASTER],
}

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
        // every flashing signal group of a highlighted intersection plays the splash bling the moment it flashes
        // (no grid, no echo, so each sound pairs with one flash): height on screen picks the note, x the pan
        name: 'Lights',
        devices: [
          { device: 'light-clicks', values: { gate: 'screen', decay: 0.5, red: 0.6, shine: 0.35, volume: -8 } },
          // a quarter-note echo that follows the BPM, softer than the dry click so the flash stays the event
          { device: 'delay', values: { mode: 'ping-pong', sync: '4n', feedback: 0.3, damp: 6000, mix: 0.28 } },
          // after the delay, so the echoes bloom into the room too; the dry click's start stays sharp
          { device: 'reverb', values: { decay: 3, mix: 0.3 } },
        ],
      },
      // red thuds the moment it flashes, off the beat if need be: tight beats groovy here
      { name: 'Bass', devices: [{ device: 'signal-bass', values: { gate: 'screen', grid: 'off', volume: -18 } }] },
    ],
    master: glueMaster,
    mappings: [
      { mod: [0, 0], target: [0, 1], key: 'bright', min: 0.35, max: 0.75 },
      { mod: [1, 0], target: [1, 1], key: 'shimmer', min: 0.3, max: 0.7 },
    ],
  },
  {
    // A steady four-on-the-floor house beat that the traffic lights play with.
    // Every Signal modulator sits first in its track (audio passes through) and drives a knob further right.
    name: 'City House',
    bpm: 124,
    tracks: [
      {
        // the steady core: kick on every beat, clap on 2 and 4, open hat on the offbeats
        name: 'Kick & Clap',
        devices: [
          {
            device: 'drum-kit-909',
            values: { bd: 'x...x...x...x...', cp: '....x.......x...', hh: '................', oh: '..x...x...x...x.', volume: -9 },
          },
        ],
      },
      {
        // more switching lights on screen → busier 16th hats and rimshots
        name: 'Hats',
        volume: -4,
        devices: [
          { device: 'signal', values: { source: 'lights: activity', smooth: 1.5 } },
          {
            device: 'drum-kit-909',
            values: { bd: '................', cp: '................', hh: 'xxxxxxxxxxxxxxxx', rim: '...x..x....x..x.', tune: 1.08, volume: -16 },
          },
          { device: 'auto-pan', values: { rate: 0.258, depth: 0.5 } },
        ],
      },
      {
        // offbeat root bass; the share of green lights opens its filter
        name: 'Bass',
        devices: [
          { device: 'signal', values: { source: 'lights: green', smooth: 2 } },
          { device: 'step-sequencer', values: { harmony: 'follow', sound: 'bass', mode: 'fixed', note: 38, pattern: '..x...x...x...x.', decay: 0.22, volume: -12 } },
          { device: 'filter', values: { filterType: 'lowpass', cutoff: 400, reso: 3 } },
        ],
      },
      {
        // chord pad that "stabs": every green/red switch on screen kicks the filter open on the next 8th
        name: 'Chords',
        volume: -3,
        devices: [
          { device: 'signal', values: { source: 'lights: hit', decay: 0.35, quantize: '8n' } },
          { device: 'voicing', values: { harmony: 'follow', octave: 4, spread: 'close', wave: 'sawtooth', attack: 0.8, release: 2, bright: 4000, volume: -22 } },
          { device: 'filter', values: { filterType: 'lowpass', cutoff: 300, reso: 5 } },
          { device: 'chorus', values: { rate: 0.6, depth: 0.5, mix: 0.4 } },
          { device: 'delay', values: { mode: 'ping-pong', sync: '8n.', feedback: 0.3, mix: 0.2 } },
        ],
      },
      {
        // one bell per light switch near the center, on the next 16th, plus a dub delay
        name: 'Lights',
        devices: [
          { device: 'signal-bells', values: { harmony: 'follow', gate: 'screen', quantize: '16n', decay: 0.8, index: 6, shine: 0.3, volume: -14 } },
          { device: 'delay', values: { mode: 'ping-pong', sync: '8n.', feedback: 0.35, mix: 0.25 } },
          { device: 'reverb', values: { decay: 3, mix: 0.3 } },
        ],
      },
      {
        // amber switches swell a phased noise wash (silent in between)
        name: 'Amber Sweep',
        devices: [
          { device: 'signal', values: { source: 'lights: amber hit', decay: 1.9, quantize: '8n' } },
          { device: 'noise', values: { color: 'white', filterType: 'bandpass', cutoff: 3000, reso: 2, rate: 0.2, depth: 0.6, volume: -48 } },
          { device: 'phaser', values: { rate: 0.258, octaves: 4, mix: 0.6 } },
          { device: 'reverb', values: { decay: 4, mix: 0.4 } },
        ],
      },
      {
        // bike and pedestrian lights get crunchy little plucks on the 16th grid
        name: 'Bike & Walk',
        devices: [
          { device: 'kind-plucks', values: { gate: 'screen', quantize: '16n', volume: -18 } },
          { device: 'crusher', values: { bits: 8, mix: 0.3 } },
          { device: 'delay', values: { mode: 'ping-pong', sync: '16n', feedback: 0.25, mix: 0.2 } },
        ],
      },
    ],
    mappings: [
      { mod: [1, 0], target: [1, 1], key: 'prob', min: 0.3, max: 1 },
      { mod: [2, 0], target: [2, 2], key: 'cutoff', min: 0.33, max: 0.6 },
      { mod: [3, 0], target: [3, 2], key: 'cutoff', min: 0.3, max: 0.72 },
      { mod: [5, 0], target: [5, 1], key: 'volume', min: 0, max: 0.62 },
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
    master: glueMaster,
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
    master: glueMaster,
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
