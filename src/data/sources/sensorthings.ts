import { setSignal } from '../../core/signalBus'
import type { SignalName } from '../../core/signals'

/**
 * Generic poller for Hamburg's OGC SensorThings API. CORS is open (*), so we call it directly.
 * See src/data/README.md for how to find datastream ids.
 */
export const STA_BASE = 'https://iot.hamburg.de/v1.1'

export interface DatastreamSource {
  signal: SignalName
  /** Datastream id (the @iot.id number) */
  datastreamId: number
  /** Raw value range used for 0..1 normalization */
  min: number
  max: number
  intervalMs?: number
}

export async function fetchLatest(datastreamId: number): Promise<number | null> {
  const url = `${STA_BASE}/Datastreams(${datastreamId})/Observations?$top=1&$orderby=phenomenonTime%20desc`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  const json = await res.json()
  const n = Number(json?.value?.[0]?.result)
  return Number.isFinite(n) ? n : null
}

export function pollDatastream(src: DatastreamSource): () => void {
  const tick = async () => {
    try {
      const raw = await fetchLatest(src.datastreamId)
      if (raw === null) return
      setSignal(src.signal, (raw - src.min) / (src.max - src.min))
      console.debug(`[data] ${src.signal} raw=${raw}`)
    } catch (e) {
      console.warn(`[data] ${src.signal} failed`, e)
    }
  }
  tick()
  const id = setInterval(tick, src.intervalMs ?? 60_000)
  return () => clearInterval(id)
}
