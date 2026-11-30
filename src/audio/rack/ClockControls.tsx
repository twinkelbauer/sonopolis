import * as Tone from 'tone'
import { setBpm, startClock, stopClock, useClock } from '../clock'

/** Global transport in the rack's tab bar: beat light, play/stop, tempo. */
export function ClockControls() {
  const bpm = useClock((s) => s.bpm)
  const running = useClock((s) => s.running)
  const beat = useClock((s) => s.step >= 0 && s.step % 4 === 0)

  return (
    <div className="clock">
      <span className={`clock-beat ${beat ? 'on' : ''}`} />
      <button
        className="clock-play"
        title={running ? 'Stop clock' : 'Start clock'}
        onClick={async () => {
          if (running) return stopClock()
          try {
            await Tone.start()
            startClock()
          } catch (e) {
            console.error('[audio] clock start failed', e)
          }
        }}
      >
        {running ? '■' : '▶'}
      </button>
      <input
        className="clock-bpm"
        type="number"
        min={40}
        max={220}
        value={bpm}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (v >= 40 && v <= 220) setBpm(v)
        }}
      />
      <span>BPM</span>
    </div>
  )
}
