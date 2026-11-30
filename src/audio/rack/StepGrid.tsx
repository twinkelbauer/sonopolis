import { useClock } from '../clock'

const STEPS = 16

/** Row of step toggles. `value` is a pattern string ('x' = on, '.' = off); the playhead follows the global clock. */
export function StepGrid({ value, onChange, position }: { value: string; onChange: (v: string) => void; position?: () => number }) {
  useClock((s) => s.step) // re-render on every clock step for the playhead
  const pos = position?.() ?? -1
  const pattern = value.padEnd(STEPS, '.')

  const toggle = (i: number) => onChange(pattern.slice(0, i) + (pattern[i] === 'x' ? '.' : 'x') + pattern.slice(i + 1))

  return (
    <div className="steps">
      {[...pattern.slice(0, STEPS)].map((c, i) => (
        <button
          key={i}
          className={`step ${c === 'x' ? 'on' : ''} ${i === pos ? 'now' : ''} ${i % 4 === 0 ? 'beat' : ''}`}
          onClick={() => toggle(i)}
        />
      ))}
    </div>
  )
}
