import type * as Tone from 'tone'

export type ParamValue = number | string

/** Describes one control. The rack renders knobs and choosers from these specs, so devices need no UI code. */
export type ParamSpec =
  | {
      type: 'knob'
      key: string
      label: string
      min: number
      max: number
      default: number
      /** Logarithmic knob travel (frequencies, rates). */
      log?: boolean
      format?: (v: number) => string
    }
  | { type: 'select'; key: string; label: string; options: readonly string[]; default: string }
  /** Step grid. Value is a string with one char per step: 'x' = on, '.' = off. Rendered as a row of toggles. */
  | { type: 'steps'; key: string; label: string; default: string }

/**
 * Describes a live visualisation. Like ParamSpec, these hold only data: the rack draws them
 * from param keys, so devices need no UI code. Every device also gets an oscilloscope and a
 * spectrum of its output automatically.
 */
export type DisplaySpec =
  /** Scrolling LFO shape. Keys point at the device params that hold wave, rate and depth. */
  | { type: 'lfo'; wave: string; rate: string; depth: string; target?: string }
  | {
      /** Filter frequency response curve. */
      type: 'filter'
      cutoff: string
      reso: string
      filterType?: BiquadFilterType
      /** Param key of a select holding the filter type (overrides `filterType`). */
      typeKey?: string
      /** Animates the cutoff with the device's 'lfo' display: ±octaves × value of the `depth` param. */
      mod?: { depth: string; octaves: number; when?: { key: string; equals: string } }
    }

/**
 * A running device inside a track's serial chain (left → right).
 * Effects get the upstream signal on `input`. Sources have no input: the rack passes upstream audio
 * around them and mixes their `output` on top.
 */
export interface DeviceInstance {
  input?: Tone.ToneAudioNode
  output: Tone.ToneAudioNode
  set(key: string, value: ParamValue): void
  dispose(): void
  /** Optional playhead for 'steps' params (index into the pattern, -1 = none). Polled by the rack on each clock step. */
  currentStep?(): number
}

/** A device type that shows up in the rack's "+" menu. */
export interface DeviceDef {
  id: string
  name: string
  description: string
  /**
   * 'source' makes sound, 'effect' processes the signal coming from the left (and must set `input`),
   * 'mixer' holds parallel chains built by the rack (only `devices/mixer.ts`).
   */
  kind: 'source' | 'effect' | 'mixer'
  params: ParamSpec[]
  displays?: DisplaySpec[]
  create(values: Record<string, ParamValue>): DeviceInstance
}
