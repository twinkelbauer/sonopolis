import { useRef } from 'react'
import type { ParamSpec } from '../devices/types'

type KnobSpec = Extract<ParamSpec, { type: 'knob' }>

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

function toNorm(s: KnobSpec, v: number) {
  return clamp01(s.log ? Math.log(v / s.min) / Math.log(s.max / s.min) : (v - s.min) / (s.max - s.min))
}
function fromNorm(s: KnobSpec, n: number) {
  return s.log ? s.min * (s.max / s.min) ** n : s.min + n * (s.max - s.min)
}

const START = -135
const END = 135
function arc(a0: number, a1: number, r = 15, c = 20) {
  const p = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180
    return `${c + r * Math.cos(rad)} ${c + r * Math.sin(rad)}`
  }
  return `M ${p(a0)} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p(a1)}`
}

/** Drag up/down to change (hold Shift for fine). Double-click resets to the default. */
export function Knob({ spec, value, onChange }: { spec: KnobSpec; value: number; onChange: (v: number) => void }) {
  const drag = useRef<{ y: number; n: number } | null>(null)
  const n = toNorm(spec, value)
  const angle = START + n * (END - START)

  return (
    <div className="knob">
      <span className="knob-label">{spec.label}</span>
      <svg
        width={40}
        height={40}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, n }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const speed = e.shiftKey ? 0.001 : 0.006
          onChange(fromNorm(spec, clamp01(drag.current.n + (drag.current.y - e.clientY) * speed)))
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={() => onChange(spec.default)}
      >
        <path d={arc(START, END)} className="knob-track" />
        {n > 0.001 && <path d={arc(START, angle)} className="knob-value" />}
        <line x1={20} y1={20} x2={20} y2={8} className="knob-needle" transform={`rotate(${angle} 20 20)`} />
      </svg>
      <span className="knob-readout">{spec.format ? spec.format(value) : value.toFixed(2)}</span>
    </div>
  )
}
