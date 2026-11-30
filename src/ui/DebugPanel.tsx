import { Leva, useControls } from 'leva'
import { useEffect } from 'react'
import { overrideSignal } from '../core/signalBus'
import { SIGNALS, SIGNAL_NAMES } from '../core/signals'

/** Leva panel: toggle "override" on a signal to fake its value with the slider. Hide with ?nodebug */
export function DebugPanel() {
  const schema = Object.fromEntries(
    SIGNAL_NAMES.flatMap((n) => [
      [`${n} override`, { value: false, hint: SIGNALS[n] }],
      [n, { value: 0.5, min: 0, max: 1, step: 0.01 }],
    ]),
  )
  const values = useControls('signals', schema) as Record<string, number | boolean>

  useEffect(() => {
    for (const n of SIGNAL_NAMES) {
      overrideSignal(n, values[`${n} override`] ? (values[n] as number) : null)
    }
  }, [values])

  return <Leva collapsed hidden={location.search.includes('nodebug')} />
}
