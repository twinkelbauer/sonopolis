import { useState } from 'react'

/** Browsers only allow audio after a user gesture, hence the click-to-enter. */
export function EnterScreen({ onEnter }: { onEnter: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
  if (state === 'done') return null

  return (
    <div className="enter">
      <h1>Sonopolis</h1>
      <p>Hamburg, as sound.</p>
      <button
        disabled={state === 'loading'}
        onClick={async () => {
          setState('loading')
          await onEnter()
          setState('done')
        }}
      >
        {state === 'loading' ? 'tuning in…' : 'enter'}
      </button>
    </div>
  )
}
