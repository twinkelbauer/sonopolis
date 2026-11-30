import { useLayoutEffect, useRef, useState } from 'react'
import { DEVICES } from '../devices'
import type { DeviceDef, ParamValue } from '../devices/types'
import { liveValue, mapKnob, setRange, startLearn, useModulation, type Mapping } from '../modulation/mappings'
import { Displays, type Taps } from './Displays'
import { getSlot } from './graph'
import { Knob, type KnobMod } from './Knob'
import { toNorm, type KnobSpec } from './norm'
import { StepGrid } from './StepGrid'

export interface RackDevice {
  uid: number
  def: DeviceDef
  values: Record<string, ParamValue>
  on: boolean
  taps: Taps
}

/** Everything the chain UI can do. Implemented by DeviceRack, which owns the state. */
export interface RackOps {
  chains: Record<string, RackDevice[]>
  add(chain: string, def: DeviceDef): void
  remove(chain: string, uid: number): void
  move(chain: string, index: number, dir: -1 | 1): void
  toggle(d: RackDevice): void
  setParam(uid: number, key: string, value: ParamValue): void
  /** Removes a modulator mapping and restores the knob's own value. */
  unmap(mappingId: number): void
}

type Kind = DeviceDef['kind']
const GROUP_LABELS: Record<Kind, string> = {
  source: 'Sources',
  effect: 'Effects',
  modulator: 'Modulators',
}

function AddMenu({ kinds, onPick }: { kinds: Kind[]; onPick: (def: DeviceDef) => void }) {
  return (
    <div className="rack-menu">
      {kinds.map((k) => (
        <div key={k} className="rack-menu-group">
          <div className="rack-menu-heading">{GROUP_LABELS[k]}</div>
          {DEVICES.filter((def) => def.kind === k).map((def) => (
            <button key={def.id} onClick={() => onPick(def)}>
              <b>{def.name}</b>
              <span>{def.description}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

/** A serial chain of device cards plus its "+" button. The caller provides the scrolling container. */
export function Chain({ chain, ops, kinds, hint }: { chain: string; ops: RackOps; kinds: Kind[]; hint: string }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const devices = ops.chains[chain] ?? []
  return (
    <>
      {devices.map((d, i) => (
        <DeviceCard key={d.uid} d={d} chain={chain} index={i} count={devices.length} ops={ops} />
      ))}
      <div className="rack-add-wrap">
        <button className="rack-add" title="Add device" onClick={() => setMenuOpen((o) => !o)}>
          +
        </button>
        {devices.length === 0 && <span className="rack-hint">{hint}</span>}
        {menuOpen && (
          <AddMenu
            kinds={kinds}
            onPick={(def) => {
              setMenuOpen(false)
              ops.add(chain, def)
            }}
          />
        )}
      </div>
    </>
  )
}

function DeviceCard(props: { d: RackDevice; chain: string; index: number; count: number; ops: RackOps }) {
  const { d, chain, index, count, ops } = props
  return (
    <div className={`device device-${d.def.kind} ${d.on ? '' : 'device-off'}`}>
      <div className="device-header">
        <button
          className={`device-power ${d.on ? 'on' : ''}`}
          title={d.on ? 'Deactivate' : 'Activate'}
          onClick={() => ops.toggle(d)}
        />
        <span className="device-name">{d.def.name}</span>
        <button
          className="device-move"
          title="Move left"
          disabled={index === 0}
          onClick={() => ops.move(chain, index, -1)}
        >
          ◀
        </button>
        <button
          className="device-move"
          title="Move right"
          disabled={index === count - 1}
          onClick={() => ops.move(chain, index, 1)}
        >
          ▶
        </button>
        <button className="device-close" title="Remove" onClick={() => ops.remove(chain, d.uid)}>
          ×
        </button>
      </div>
      <Displays
        specs={d.def.displays}
        values={d.values}
        taps={d.taps}
        audio={d.def.kind !== 'modulator'}
        modValue={
          d.def.kind === 'modulator' || d.def.displays?.some((s) => s.type === 'signal')
            ? () => getSlot(d.uid)?.inst.modValue?.() ?? 0
            : undefined
        }
      />
      {d.def.params.map(
        (p) =>
          p.type === 'steps' && (
            <div key={p.key} className="device-steps" title={p.hint}>
              {p.hint && <span className="steps-label">{p.label}</span>}
              <StepGrid
                value={d.values[p.key] as string}
                onChange={(v) => ops.setParam(d.uid, p.key, v)}
                position={() => getSlot(d.uid)?.inst.currentStep?.() ?? -1}
              />
            </div>
          ),
      )}
      <Params d={d} ops={ops} />
      {d.def.kind === 'modulator' && <MapPanel d={d} ops={ops} />}
    </div>
  )
}

/**
 * Packs knobs into as many rows as fit the device's height, then flows into extra columns,
 * so a taller rack shows the controls in a compact block instead of one long row.
 */
function useFillRows() {
  const ref = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState(1)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const style = getComputedStyle(el)
      const gap = parseFloat(style.rowGap) || 0
      const avail = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      const kids = Array.from(el.children) as HTMLElement[]
      const item = Math.max(0, ...kids.map((k) => k.offsetHeight))
      if (!item) return
      setRows(Math.max(1, Math.min(kids.length, Math.floor((avail + gap) / (item + gap)))))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, rows] as const
}

function Params({ d, ops }: { d: RackDevice; ops: RackOps }) {
  const [bodyRef, rows] = useFillRows()
  const learning = useModulation((s) => s.learning)
  const mappings = useModulation((s) => s.mappings)

  function knobMod(spec: KnobSpec, value: number): KnobMod | undefined {
    if (learning !== null && learning !== d.uid)
      return { state: 'learn', onLearn: () => mapKnob(d.uid, spec.key, toNorm(spec, value)) }
    const m = mappings.find((x) => x.targetUid === d.uid && x.key === spec.key)
    if (m) return { state: 'mapped', range: [m.min, m.max], live: () => liveValue(d.uid, spec.key) }
  }

  return (
    <div ref={bodyRef} className="device-body" style={{ gridTemplateRows: `repeat(${rows}, auto)` }}>
      {d.def.params.map((p) =>
        p.type === 'steps' ? null : p.type === 'knob' ? (
          <Knob
            key={p.key}
            spec={p}
            value={d.values[p.key] as number}
            onChange={(v) => ops.setParam(d.uid, p.key, v)}
            mod={knobMod(p, d.values[p.key] as number)}
          />
        ) : (
          <label key={p.key} className="chooser">
            <span className="knob-label">{p.label}</span>
            <select value={d.values[p.key] as string} onChange={(e) => ops.setParam(d.uid, p.key, e.target.value)}>
              {p.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ),
      )}
    </div>
  )
}

/** Modulator footer: "Map" (then click any knob in the rack) and the list of mapped knobs with their ranges. */
function MapPanel({ d, ops }: { d: RackDevice; ops: RackOps }) {
  const learning = useModulation((s) => s.learning === d.uid)
  const mappings = useModulation((s) => s.mappings).filter((m) => m.modUid === d.uid)
  const devices = Object.values(ops.chains).flat()

  const name = (m: Mapping) => {
    const t = devices.find((x) => x.uid === m.targetUid)
    const p = t?.def.params.find((x) => x.key === m.key)
    return `${t?.def.name ?? '?'} › ${p?.label ?? m.key}`
  }
  const pct = (v: number) => `${Math.round(v * 100)}%`

  return (
    <div className="map-panel">
      <button
        className={`map-btn ${learning ? 'on' : ''}`}
        title={learning ? 'Click a knob to map it (Esc cancels)' : 'Map this signal onto a knob'}
        onClick={() => startLearn(learning ? null : d.uid)}
      >
        {learning ? 'Click a knob…' : 'Map'}
      </button>
      {mappings.map((m) => (
        <div key={m.id} className="map-row">
          <span className="map-name" title={name(m)}>
            {name(m)}
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={m.min}
            title={`At signal 0: ${pct(m.min)}`}
            onChange={(e) => setRange(m.id, { min: +e.target.value })}
          />
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={m.max}
            title={`At signal 1: ${pct(m.max)}`}
            onChange={(e) => setRange(m.id, { max: +e.target.value })}
          />
          <button className="device-close" title="Remove mapping" onClick={() => ops.unmap(m.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
