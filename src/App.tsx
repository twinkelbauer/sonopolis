import { useEffect } from 'react'
import { startAudio } from './audio/engine'
import { DeviceRack } from './audio/rack/DeviceRack'
import { startData } from './data'
import { isEnabled } from './flags'
import { DebugPanel } from './ui/DebugPanel'
import { EnterScreen } from './ui/EnterScreen'
import { Scene } from './visuals/Scene'

/** Wiring only. Teams work inside their folders, not here. */
export function App() {
  useEffect(() => {
    if (isEnabled('data')) startData()
  }, [])
  return (
    <>
      {isEnabled('map') && <Scene />}
      {isEnabled('debug') && <DebugPanel />}
      {isEnabled('rack') && <DeviceRack />}
      <EnterScreen onEnter={startAudio} />
    </>
  )
}
