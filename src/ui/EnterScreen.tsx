import { useMemo, useRef, useState } from 'react'
import { emitEnter } from '../core/app'
import { ShaderCanvas } from './fx/ShaderCanvas'
import { splashRingSpeed, splashRingsFrag } from './fx/splashRings'

const TITLE = 'Streetlight Symphony'
const EXIT_MS = 1100

/** Browsers only allow audio after a user gesture, hence the click-to-enter. */
export function EnterScreen({ onEnter }: { onEnter: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'loading' | 'leaving' | 'done'>('idle')
  const leavingSince = useRef<number | null>(null)
  const uniforms = useMemo(() => ({ uBurst: { value: 0 }, uPhase: { value: 0 } }), [])

  if (state === 'done') return null

  return (
    <div className={`enter${state === 'leaving' ? ' enter--leaving' : ''}`}>
      <ShaderCanvas
        className="enter__fx"
        fragmentShader={splashRingsFrag}
        uniforms={uniforms}
        onFrame={(u, dt) => {
          if (leavingSince.current !== null) {
            u.uBurst.value = Math.min(1, (performance.now() - leavingSince.current) / EXIT_MS)
          }
          u.uPhase.value += dt * splashRingSpeed(u.uBurst.value)
        }}
      />
      <div className="enter__content">
        <h1 aria-label={TITLE}>
          {TITLE.split(' ').map((word, w, words) => {
            const offset = words.slice(0, w).join('').length
            return (
              <span key={w} className="enter__word">
                {[...word].map((ch, c) => {
                  const i = offset + c
                  return (
                    <span key={c} style={{ animationDelay: `${0.15 + i * 0.07}s, ${1.4 + i * 0.12}s` }}>
                      {ch}
                    </span>
                  )
                })}
              </span>
            )
          })}
        </h1>
        <p>Hamburg, as sound.</p>
        <button
          disabled={state !== 'idle'}
          onClick={async () => {
            setState('loading')
            try {
              await onEnter()
            } catch (e) {
              console.error('[ui] enter failed', e)
              setState('idle')
              return
            }
            leavingSince.current = performance.now()
            setState('leaving')
            emitEnter()
            setTimeout(() => setState('done'), EXIT_MS)
          }}
        >
          <span>{state === 'idle' ? 'enter' : 'tuning in…'}</span>
        </button>
      </div>
    </div>
  )
}
