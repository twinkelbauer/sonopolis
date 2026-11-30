import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { playSplashBling } from '../audio/splashBling'
import { emitEnter } from '../core/app'
import { ShaderCanvas } from './fx/ShaderCanvas'
import { CLICK_SLOTS, splashRingSpeed, splashRingsFrag } from './fx/splashRings'

const TITLE = 'Streetlight Symphony'
const EXIT_MS = 1100

/** Browsers only allow audio after a user gesture, hence the click-to-enter. */
export function EnterScreen({ onEnter }: { onEnter: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'loading' | 'leaving' | 'done'>('idle')
  const leavingSince = useRef<number | null>(null)
  const uniforms = useMemo(
    () => ({
      uBurst: { value: 0 },
      uPhase: { value: 0 },
      uClicks: { value: Array.from({ length: CLICK_SLOTS }, () => new THREE.Vector3(0, 0, -1e3)) },
    }),
    [],
  )
  const shaderTime = useRef(0)
  const nextClick = useRef(0)

  if (state === 'done') return null

  return (
    <div
      className={`enter${state === 'leaving' ? ' enter--leaving' : ''}`}
      onPointerDown={(e) => {
        // Clicking anywhere but the button sends rings out from the click point.
        if (state !== 'idle' || (e.target as Element).closest('button')) return
        const rect = e.currentTarget.getBoundingClientRect()
        const x = (e.clientX - rect.left - rect.width / 2) / rect.height
        const y = (rect.height / 2 - (e.clientY - rect.top)) / rect.height
        uniforms.uClicks.value[nextClick.current].set(x, y, shaderTime.current)
        nextClick.current = (nextClick.current + 1) % CLICK_SLOTS
        playSplashBling((2 * (e.clientX - rect.left)) / rect.width - 1, 1 - (e.clientY - rect.top) / rect.height)
      }}
    >
      <ShaderCanvas
        className="enter__fx"
        fragmentShader={splashRingsFrag}
        uniforms={uniforms}
        onFrame={(u, dt) => {
          shaderTime.current = u.uTime.value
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
