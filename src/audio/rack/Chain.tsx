import { useState } from 'react'
import { DEVICES } from '../devices'
import type { DeviceDef, ParamValue } from '../devices/types'
import { Displays, type Taps } from './Displays'
import { getSlot } from './graph'
import { Knob } from './Knob'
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
}

type Kind = DeviceDef['kind']
const GROUP_LABELS: Record<Kind, string> = {
  source: 'Sources',
  effect: 'Effects',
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
      <Displays specs={d.def.displays} values={d.values} taps={d.taps} />
      {d.def.params.map(
        (p) =>
          p.type === 'steps' && (
            <div key={p.key} className="device-steps">
              <StepGrid
                value={d.values[p.key] as string}
                onChange={(v) => ops.setParam(d.uid, p.key, v)}
                position={() => getSlot(d.uid)?.inst.currentStep?.() ?? -1}
              />
            </div>
          ),
      )}
      <Params d={d} ops={ops} />
    </div>
  )
}

function Params({ d, ops }: { d: RackDevice; ops: RackOps }) {
  return (
    <div className="device-body">
      {d.def.params.map((p) =>
        p.type === 'steps' ? null : p.type === 'knob' ? (
          <Knob
            key={p.key}
            spec={p}
            value={d.values[p.key] as number}
            onChange={(v) => ops.setParam(d.uid, p.key, v)}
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
