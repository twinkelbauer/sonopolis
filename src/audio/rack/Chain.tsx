import { useEffect, useRef, useState } from 'react'
import { DEVICES } from '../devices'
import type { DeviceDef, ParamValue } from '../devices/types'
import { Displays, type Taps } from './Displays'
import { getSlot, getStripLevel } from './graph'
import { Knob } from './Knob'
import { StepGrid } from './StepGrid'

export interface Strip {
  /** Chain key of the strip's device chain. */
  key: string
  name: string
  volume: number
  pan: number
  muted: boolean
  solo: boolean
}

export interface RackDevice {
  uid: number
  def: DeviceDef
  values: Record<string, ParamValue>
  on: boolean
  taps: Taps
  /** Mixer only: one strip per parallel chain, and the one shown for editing. */
  strips?: Strip[]
  selected?: string
}

/** Everything the chain UI can do. Implemented by DeviceRack, which owns the state. */
export interface RackOps {
  chains: Record<string, RackDevice[]>
  add(chain: string, def: DeviceDef): void
  remove(chain: string, uid: number): void
  move(chain: string, index: number, dir: -1 | 1): void
  toggle(d: RackDevice): void
  setParam(uid: number, key: string, value: ParamValue): void
  addStrip(mixerUid: number, source: DeviceDef): void
  removeStrip(mixerUid: number, key: string): void
  setStrip(mixerUid: number, key: string, patch: Partial<Strip>): void
  selectStrip(mixerUid: number, key: string): void
}

type Kind = DeviceDef['kind']
const GROUP_LABELS: Record<Kind, string> = { source: 'Sources', effect: 'Effects', mixer: 'Racks' }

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
        <button className="device-move" title="Move left" disabled={index === 0} onClick={() => ops.move(chain, index, -1)}>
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
      {d.def.kind === 'mixer' ? (
        <MixerBody d={d} ops={ops} />
      ) : (
        <>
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
        </>
      )}
    </div>
  )
}

function Params({ d, ops }: { d: RackDevice; ops: RackOps }) {
  return (
    <div className="device-body">
      {d.def.params.map((p) =>
        p.type === 'steps' ? null : p.type === 'knob' ? (
          <Knob key={p.key} spec={p} value={d.values[p.key] as number} onChange={(v) => ops.setParam(d.uid, p.key, v)} />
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

/** Mixer device: channel strips on the left, the selected strip's chain on the right. */
function MixerBody({ d, ops }: { d: RackDevice; ops: RackOps }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const strips = d.strips ?? []
  const selected = strips.find((s) => s.key === d.selected)
  const anySolo = strips.some((s) => s.solo)

  return (
    <div className="mixer">
      <div className="mixer-strips">
        {strips.map((s) => (
          <StripView
            key={s.key}
            s={s}
            mixerUid={d.uid}
            selected={s === selected}
            silenced={s.muted || (anySolo && !s.solo)}
            ops={ops}
          />
        ))}
        <div className="mixer-add">
          <button className="rack-add" title="Add a chain with a new source" onClick={() => setMenuOpen((o) => !o)}>
            +
          </button>
          {strips.length === 0 && <span className="rack-hint">Add a source</span>}
          {menuOpen && (
            <AddMenu
              kinds={['source']}
              onPick={(def) => {
                setMenuOpen(false)
                ops.addStrip(d.uid, def)
              }}
            />
          )}
        </div>
        <Params d={d} ops={ops} />
      </div>
      {selected && (
        <div className="mixer-chain">
          <Chain key={selected.key} chain={selected.key} ops={ops} kinds={['source', 'effect']} hint={`Add to ${selected.name}`} />
        </div>
      )}
    </div>
  )
}

function StripView(props: { s: Strip; mixerUid: number; selected: boolean; silenced: boolean; ops: RackOps }) {
  const { s, mixerUid, selected, silenced, ops } = props
  const set = (patch: Partial<Strip>) => ops.setStrip(mixerUid, s.key, patch)
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation()
    fn()
  }
  const pan = Math.abs(s.pan) < 0.02 ? 'C' : `${Math.round(Math.abs(s.pan) * 50)}${s.pan < 0 ? 'L' : 'R'}`

  return (
    <div
      className={`strip ${selected ? 'selected' : ''} ${silenced ? 'silenced' : ''}`}
      onClick={() => ops.selectStrip(mixerUid, s.key)}
      title="Click to edit this chain"
    >
      <div
        className="strip-name"
        title="Double-click to rename"
        onDoubleClick={() => {
          const name = prompt('Chain name', s.name)?.trim()
          if (name) set({ name })
        }}
      >
        {s.name}
      </div>
      <input
        className="strip-pan"
        type="range"
        min={-1}
        max={1}
        step={0.02}
        value={s.pan}
        title={`Pan ${pan} (double-click to center)`}
        onChange={(e) => set({ pan: +e.target.value })}
        onDoubleClick={() => set({ pan: 0 })}
      />
      <div className="strip-fader">
        <StripMeter chain={s.key} />
        <input
          className="strip-vol"
          type="range"
          min={-48}
          max={6}
          step={0.5}
          value={s.volume}
          title="Volume (double-click for 0 dB)"
          onChange={(e) => set({ volume: +e.target.value })}
          onDoubleClick={() => set({ volume: 0 })}
        />
      </div>
      <div className="strip-readout">{s.volume <= -48 ? '-∞' : s.volume.toFixed(1)}</div>
      <div className="strip-buttons">
        <button className={`strip-btn mute ${s.muted ? 'on' : ''}`} title="Mute" onClick={stop(() => set({ muted: !s.muted }))}>
          M
        </button>
        <button className={`strip-btn solo ${s.solo ? 'on' : ''}`} title="Solo" onClick={stop(() => set({ solo: !s.solo }))}>
          S
        </button>
        <button className="device-close" title="Remove chain" onClick={stop(() => ops.removeStrip(mixerUid, s.key))}>
          ×
        </button>
      </div>
    </div>
  )
}

function StripMeter({ chain }: { chain: string }) {
  const fill = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const dB = 20 * Math.log10(Math.max(getStripLevel(chain), 1e-6))
      const el = fill.current
      if (el) {
        el.style.height = `${Math.min(1, Math.max(0, (dB + 60) / 60)) * 100}%`
        el.classList.toggle('clip', dB > -1)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [chain])
  return (
    <div className="strip-meter">
      <div ref={fill} className="strip-meter-fill" />
    </div>
  )
}
