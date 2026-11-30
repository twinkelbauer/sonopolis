import { useEffect, useRef } from 'react'
import { getStripLevel, MASTER_ID, MIN_DB, trackChain } from './graph'

export interface MixTrack {
  id: number
  name: string
  muted: boolean
  solo: boolean
  /** dB, MIN_DB..6 */
  volume: number
  /** -1..1 */
  pan: number
}

/** A track is silent when muted, or when another track is soloed and it isn't. Solo never silences the master. */
export const isSilenced = (t: MixTrack, tracks: MixTrack[]) =>
  t.muted || (t.id !== MASTER_ID && tracks.some((x) => x.solo) && !t.solo)

/** Mixer view: one channel strip per track tab plus the master on the right, for balancing their levels. */
export function Mixer(props: {
  tracks: MixTrack[]
  master: MixTrack
  activeId: number
  deviceCount: (id: number) => number
  onChange: (id: number, patch: Partial<MixTrack>) => void
  onOpen: (id: number) => void
}) {
  const { tracks, master, activeId, deviceCount, onChange, onOpen } = props
  return (
    <div className="mixer">
      {tracks.map((t) => (
        <ChannelStrip
          key={t.id}
          t={t}
          active={t.id === activeId}
          silenced={isSilenced(t, tracks)}
          devices={deviceCount(t.id)}
          set={(patch) => onChange(t.id, patch)}
          open={() => onOpen(t.id)}
        />
      ))}
      {tracks.length === 0 && <span className="rack-hint">No tracks</span>}
      <ChannelStrip
        t={master}
        master
        active={master.id === activeId}
        silenced={master.muted}
        devices={deviceCount(master.id)}
        set={(patch) => onChange(master.id, patch)}
        open={() => onOpen(master.id)}
      />
    </div>
  )
}

function ChannelStrip(props: {
  t: MixTrack
  /** The master strip: no solo, sits on the right. */
  master?: boolean
  active: boolean
  silenced: boolean
  devices: number
  set: (patch: Partial<MixTrack>) => void
  open: () => void
}) {
  const { t, master = false, active, silenced, devices, set, open } = props
  const pan = Math.abs(t.pan) < 0.02 ? 'C' : `${Math.round(Math.abs(t.pan) * 50)}${t.pan < 0 ? 'L' : 'R'}`

  return (
    <div className={`strip ${master ? 'master' : ''} ${active ? 'active' : ''} ${silenced ? 'silenced' : ''}`}>
      <button className="strip-name" title="Show this track's devices" onClick={open}>
        {t.name}
      </button>
      <span className="strip-devices">
        {devices} device{devices === 1 ? '' : 's'}
      </span>
      <input
        className="strip-pan"
        type="range"
        min={-1}
        max={1}
        step={0.02}
        value={t.pan}
        title="Pan (double-click to center)"
        onChange={(e) => set({ pan: +e.target.value })}
        onDoubleClick={() => set({ pan: 0 })}
      />
      <span className="strip-readout">{pan}</span>
      <div className="strip-fader">
        <StripMeter chain={trackChain(t.id)} />
        <input
          className="strip-vol"
          type="range"
          min={MIN_DB}
          max={6}
          step={0.5}
          value={t.volume}
          title="Volume (double-click for 0 dB)"
          onChange={(e) => set({ volume: +e.target.value })}
          onDoubleClick={() => set({ volume: 0 })}
        />
      </div>
      <span className="strip-readout">{t.volume <= MIN_DB ? '-∞' : `${t.volume.toFixed(1)} dB`}</span>
      <div className="strip-buttons">
        <button className={`strip-btn mute ${t.muted ? 'on' : ''}`} title="Mute" onClick={() => set({ muted: !t.muted })}>
          M
        </button>
        {!master && (
          <button className={`strip-btn solo ${t.solo ? 'on' : ''}`} title="Solo" onClick={() => set({ solo: !t.solo })}>
            S
          </button>
        )}
      </div>
    </div>
  )
}

/** One rAF loop for every strip meter instead of one per strip. */
const meterSubs = new Set<() => void>()
let meterRaf = 0
function meterLoop() {
  if (!document.hidden) meterSubs.forEach((fn) => fn())
  meterRaf = meterSubs.size ? requestAnimationFrame(meterLoop) : 0
}
function onMeterFrame(fn: () => void) {
  meterSubs.add(fn)
  if (!meterRaf) meterRaf = requestAnimationFrame(meterLoop)
  return () => {
    meterSubs.delete(fn)
  }
}

/** Peak meter, green → red near clipping. Reads the analyser directly on every frame. */
function StripMeter({ chain }: { chain: string }) {
  const fill = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      onMeterFrame(() => {
        const dB = 20 * Math.log10(Math.max(getStripLevel(chain), 1e-6))
        const el = fill.current
        if (el) {
          el.style.height = `${Math.min(1, Math.max(0, (dB + 60) / 60)) * 100}%`
          el.classList.toggle('clip', dB > -1)
        }
      }),
    [chain],
  )
  return (
    <div className="strip-meter">
      <div ref={fill} className="strip-meter-fill" />
    </div>
  )
}
