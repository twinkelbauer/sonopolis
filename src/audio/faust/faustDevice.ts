import * as Tone from 'tone'
import type { DeviceDef, ParamSpec, ParamValue } from '../devices/types'
import { createBridge } from './bridge'
import { loadFaust, type FaustInstrument, type FaustName } from './loader'

/**
 * Turns a precompiled Faust DSP into a rack source device. `create()` is synchronous (the rack wires
 * `output` at once), so the device returns its bridge right away and attaches the worklet when it has
 * loaded; notes fired before that are dropped, like the 909 kit before its samples arrive.
 */
export interface FaustHooks {
  /** Latest knob values, by key. */
  values: Record<string, ParamValue>
  /** Set a Faust parameter by label at an audio time (sample-accurate). No-op until the worklet runs. */
  param(label: string, value: number, time?: number): void
  ready(): boolean
}

export interface FaustBinding {
  /** Runs once the worklet is live: subscribe to events here. Returns the cleanup. */
  start?(): () => void
  /** Knobs that are neither Faust params nor `volume`. */
  set?(key: string, value: ParamValue): void
}

export interface FaustDeviceSpec {
  id: string
  name: string
  description: string
  dsp: FaustName
  params: ParamSpec[]
  /** Knob keys that are Faust parameters with the same label; pushed on load and on every change. */
  faustParams: string[]
  bind(hooks: FaustHooks): FaustBinding
}

export function faustDevice(spec: FaustDeviceSpec): DeviceDef {
  const faustKeys = new Set(spec.faustParams)
  return {
    id: spec.id,
    name: spec.name,
    description: spec.description,
    kind: 'source',
    params: spec.params,

    create(initial) {
      const values: Record<string, ParamValue> = { ...initial }
      const out = new Tone.Volume(typeof values.volume === 'number' ? values.volume : 0)
      const bridge = createBridge()
      bridge.output.connect(out)
      let inst: FaustInstrument | null = null
      let disposed = false
      let stop: (() => void) | undefined
      const warned = new Set<string>()

      const param = (label: string, value: number, time?: number) => {
        if (!inst) return
        const path = inst.paths[label]
        if (!path) {
          if (!warned.has(label)) {
            warned.add(label)
            console.warn(`[faust] ${spec.id}: no parameter "${label}" in ${spec.dsp}`)
          }
          return
        }
        inst.node.setParamValue(path, value, time)
      }
      const binding = spec.bind({ values, param, ready: () => !!inst })

      loadFaust(spec.dsp).then(
        (loaded) => {
          if (disposed) return loaded.node.destroy()
          inst = loaded
          bridge.attach(loaded.node)
          faustKeys.forEach((k) => param(k, values[k] as number))
          stop = binding.start?.()
          console.info(`[faust] ${spec.id} ready (${spec.dsp})`)
        },
        (e) => console.error(`[faust] ${spec.id} failed to load ${spec.dsp}`, e),
      )

      return {
        output: out,
        set(key, value) {
          values[key] = value
          if (key === 'volume') out.volume.rampTo(value as number, 0.05)
          else if (faustKeys.has(key)) param(key, value as number)
          else binding.set?.(key, value)
        },
        dispose() {
          disposed = true
          stop?.()
          inst?.node.destroy()
          bridge.dispose()
          out.dispose()
        },
      }
    },
  }
}
