import { useEffect } from 'react'
import { startAudio } from './audio/engine'
import { DeviceRack } from './audio/rack/DeviceRack'
import { startData } from './data'
import { isEnabled } from './flags'
import { DebugPanel } from './ui/DebugPanel'
import { EasterEgg } from './ui/EasterEgg'
import { EnterScreen } from './ui/EnterScreen'
import { Legal } from './ui/Legal'
import { Scene } from './visuals/Scene'

/** Wiring only. Teams work inside their folders, not here. */
export function App() {
  useEffect(() => {
    if (isEnabled('data')) startData()
    // Build audio right away; it becomes audible on the first click or key (browser autoplay rule).
    startAudio().catch(() => {})
  }, [])
  return (
    <>
      {isEnabled('map') && <Scene />}
      {isEnabled('debug') && <DebugPanel />}
      {isEnabled('rack') && <DeviceRack />}
      <EnterScreen onEnter={startAudio} />
      <Legal />
      <EasterEgg />
    </>
  )
}
