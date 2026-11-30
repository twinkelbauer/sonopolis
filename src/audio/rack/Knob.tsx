import { useEffect, useRef } from 'react'
import { clamp01, fromNorm, toNorm, type KnobSpec } from './norm'

const START = -135
const END = 135
function arc(a0: number, a1: number, r = 15, c = 20) {
  const p = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180
    return `${c + r * Math.cos(rad)} ${c + r * Math.sin(rad)}`
  }
  return `M ${p(a0)} A ${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 >= a0 ? 1 : 0} ${p(a1)}`
}
const angleOf = (n: number) => START + n * (END - START)

/**
 * Modulation state of a knob:
 *  - learn:  a modulator waits for a target; clicking the knob maps it
 *  - mapped: a modulator drives the knob; `range` is its min..max travel, `live()` the current travel
 */
export type KnobMod =
  | { state: 'learn'; onLearn: () => void }
  | { state: 'mapped'; range: [number, number]; live: () => number | undefined }

/** Drag up/down to change (hold Shift for fine). Double-click resets to the default. */
export function Knob(props: { spec: KnobSpec; value: number; onChange: (v: number) => void; mod?: KnobMod }) {
  const { spec, value, onChange, mod } = props
  const drag = useRef<{ y: number; n: number } | null>(null)
  const n = toNorm(spec, value)
  const mapped = mod?.state === 'mapped'

  // mapped knobs follow the modulator: needle and readout update outside React at frame rate
  const needle = useRef<SVGLineElement>(null)
  const live = useRef<SVGPathElement>(null)
  const readout = useRef<HTMLSpanElement>(null)
  const liveFn = mapped ? mod.live : null
  useEffect(() => {
    if (!liveFn) return
    let raf = 0
    const tick = () => {
      const ln = liveFn()
      if (ln !== undefined) {
        const a = angleOf(clamp01(ln))
        needle.current?.setAttribute('transform', `rotate(${a} 20 20)`)
        live.current?.setAttribute('d', arc(START, a, 11))
        const v = fromNorm(spec, clamp01(ln))
        if (readout.current) readout.current.textContent = spec.format ? spec.format(v) : v.toFixed(2)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [liveFn, spec])

  const cls = `knob ${mod ? `knob-${mod.state}` : ''}`
  const [r0, r1] = mapped ? mod.range : [0, 0]

  return (
    <div className={cls} onClick={mod?.state === 'learn' ? mod.onLearn : undefined} title={mapped ? 'Mapped to a modulator' : undefined}>
      <span className="knob-label">{spec.label}</span>
      <svg
        width={40}
        height={40}
        onPointerDown={(e) => {
          if (mod) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, n }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const speed = e.shiftKey ? 0.001 : 0.006
          onChange(fromNorm(spec, clamp01(drag.current.n + (drag.current.y - e.clientY) * speed)))
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={() => !mod && onChange(spec.default)}
      >
        <path d={arc(START, END)} className="knob-track" />
        {mapped ? (
          <>
            {Math.abs(r1 - r0) > 0.001 && <path d={arc(angleOf(r0), angleOf(r1))} className="knob-range" />}
            <path ref={live} className="knob-live" />
          </>
        ) : (
          n > 0.001 && <path d={arc(START, angleOf(n))} className="knob-value" />
        )}
        <line key={mapped ? 'live' : 'base'} ref={needle} x1={20} y1={20} x2={20} y2={8} className="knob-needle" transform={`rotate(${angleOf(n)} 20 20)`} />
      </svg>
      <span key={mapped ? 'live' : 'base'} ref={readout} className="knob-readout">
        {spec.format ? spec.format(value) : value.toFixed(2)}
      </span>
    </div>
  )
}
