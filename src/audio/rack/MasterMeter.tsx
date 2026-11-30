import { useEffect, useRef } from 'react'
import { getMasterStats } from '../fx/chain'

/** Master peak bar and compressor gain reduction in the tab bar, so ducking is visible, not guessed. */
export function MasterMeter() {
  const fill = useRef<HTMLDivElement>(null)
  const gr = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const { peakDb, reductionDb } = getMasterStats()
      if (fill.current) {
        fill.current.style.width = `${Math.min(1, Math.max(0, (peakDb + 60) / 60)) * 100}%`
        fill.current.classList.toggle('clip', peakDb > -1)
      }
      if (gr.current) {
        gr.current.textContent = `GR ${reductionDb < -0.5 ? reductionDb.toFixed(0) : '0'} dB`
        gr.current.classList.toggle('hot', reductionDb < -6)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div className="master-meter" title="Master peak and compressor gain reduction">
      <div className="master-meter-bar">
        <div ref={fill} className="master-meter-fill" />
      </div>
      <span ref={gr} className="master-meter-gr">
        GR 0 dB
      </span>
    </div>
  )
}
