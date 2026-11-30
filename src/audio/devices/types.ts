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
      /** Animates the cutoff with the device's 'lfo' display: ±octaves × value of the `depth` param. */
      mod?: { depth: string; octaves: number; when?: { key: string; equals: string } }
    }

/** A running device. Its output goes into the rack channel, then into the master FX chain. */
export interface DeviceInstance {
  output: Tone.ToneAudioNode
  set(key: string, value: ParamValue): void
  dispose(): void
}

/** A device type that shows up in the rack's "+" menu. */
export interface DeviceDef {
  id: string
  name: string
  description: string
  params: ParamSpec[]
  displays?: DisplaySpec[]
  create(values: Record<string, ParamValue>): DeviceInstance
}
