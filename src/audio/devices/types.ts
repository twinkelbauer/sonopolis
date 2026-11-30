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
  create(values: Record<string, ParamValue>): DeviceInstance
}
