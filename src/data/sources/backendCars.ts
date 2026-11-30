import { setCarCounters, type CarCounter } from '../../core/cars'

/**
 * Car counts from our Go backend (server/cars.go, protocol: docs/api/openapi.yaml → /ws).
 * Subscribes to all "cars" points (only ~830 stations, so no bbox) and reconnects on drop.
 * The backend polls the upstream feed every 5 minutes; updates arrive when a count changes.
 *
 * Active with ?source=live. Backend URL: VITE_BACKEND_WS, default ws://<this host>:8080/ws.
 */

const WS_URL: string = import.meta.env.VITE_BACKEND_WS ?? `ws://${location.hostname}:8080/ws`
const LABEL = 'cars'

interface Point {
  id: string
  lat: number
  lon: number
  value: number
  updatedAt: string
}

type ServerMessage =
  | { type: 'snapshot'; points: Point[] }
  | { type: 'update'; point: Point; prev: number | null }
  | { type: 'delete'; id: string }
  | { type: 'error'; message: string }

const toCounter = (p: Point): CarCounter => ({
  id: p.id,
  lon: p.lon,
  lat: p.lat,
  count: p.value,
  ts: Date.parse(p.updatedAt) || Date.now(),
})

let started = false

export function startBackendCars() {
  if (started) return
  started = true
  let retryMs = 1000

  const connect = () => {
    const ws = new WebSocket(WS_URL)
    ws.onopen = () => {
      retryMs = 1000
      ws.send(JSON.stringify({ type: 'subscribe', labels: [LABEL] }))
    }
    ws.onmessage = (e) => {
      let m: ServerMessage
      try {
        m = JSON.parse(e.data) as ServerMessage
      } catch (err) {
        console.error('[data] backend cars: unparsable message', String(e.data).slice(0, 300), err)
        return
      }
      if (m.type === 'snapshot') setCarCounters(m.points.map(toCounter))
      else if (m.type === 'update') setCarCounters([toCounter(m.point)])
      else if (m.type === 'error') console.warn('[data] backend cars:', m.message)
    }
    ws.onerror = () => console.error(`[data] backend cars websocket error (${WS_URL})`)
    ws.onclose = (e) => {
      console.warn(`[data] backend cars disconnected (code ${e.code}${e.reason ? `: ${e.reason}` : ''}), retrying in ${retryMs} ms`)
      setTimeout(connect, retryMs)
      retryMs = Math.min(retryMs * 2, 15_000)
    }
  }
  connect()
}
