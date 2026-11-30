import { emitPhaseChange, getSignalById, setTrafficSignals, type Phase, type SignalKind, type TrafficSignal } from '../../core/traffic'
import { viewport, type Bounds } from '../../core/viewport'
import { BACKEND_WS_URL } from './backendUrl'

/**
 * Live traffic lights from our Go backend (server/, protocol: docs/api/openapi.yaml → /ws).
 * Subscribes to the "traffic lights" points inside the map viewport, resubscribes when the map moves,
 * and turns each value change into a PhaseChange. Reconnects automatically.
 *
 * Active by default (off with ?source=fake). Backend URL: see backendUrl.ts (same-origin /api/ws via the Vite proxy).
 */

const WS_URL = BACKEND_WS_URL
const LABEL = 'traffic lights'
const PAD = 0.25 // subscribe slightly beyond the viewport so lights at the edge are already known
const RESUBSCRIBE_DEBOUNCE_MS = 300
const STATE_UNKNOWN = 9 // TLD: no state reported

interface Point {
  id: string
  lat: number
  lon: number
  value: number
  label: string
  kind?: string
  intersection?: string
  group?: string
  updatedAt: string
}

const KINDS: SignalKind[] = ['car', 'bike', 'pedestrian', 'other']
const asKind = (k?: string): SignalKind => (KINDS.includes(k as SignalKind) ? (k as SignalKind) : 'other')

type ServerMessage =
  | { type: 'snapshot'; points: Point[] }
  | { type: 'update'; point: Point; prev: number | null }
  | { type: 'delete'; id: string }
  | { type: 'error'; message: string }

/** Raw TLD signal state → Phase. Flashing states map to their base color. */
export function decodePhase(v: number | null): Phase {
  switch (v) {
    case 0: return 'off'
    case 1: return 'red'
    case 2: case 5: return 'amber'
    case 3: case 6: return 'green'
    case 4: return 'redAmber'
    default: return 'unknown'
  }
}

const toSignal = (p: Point): TrafficSignal => ({
  id: p.id,
  lon: p.lon,
  lat: p.lat,
  kind: asKind(p.kind),
  intersectionId: p.intersection || undefined,
  groupId: p.group || undefined,
  phase: decodePhase(p.value),
})

function paddedBBox(b: Bounds): Bounds {
  const [w, s, e, n] = b
  const dx = (e - w) * PAD
  const dy = (n - s) * PAD
  return [w - dx, s - dy, e + dx, n + dy]
}

let started = false

export function startBackendTraffic() {
  if (started) return
  started = true

  let ws: WebSocket | null = null
  let retryMs = 1000
  let timer: ReturnType<typeof setTimeout> | undefined

  const subscribe = () => {
    const { bounds } = viewport.getState()
    if (!ws || ws.readyState !== WebSocket.OPEN || !bounds) return
    // excludeValues: the server skips never-reporting lanes (state 9), which we would drop anyway.
    ws.send(JSON.stringify({ type: 'subscribe', labels: [LABEL], bbox: paddedBBox(bounds), excludeValues: [STATE_UNKNOWN] }))
  }

  const connect = () => {
    ws = new WebSocket(WS_URL)
    ws.onopen = () => {
      retryMs = 1000
      console.info(`[data] backend traffic connected: ${WS_URL}`)
      subscribe()
    }
    ws.onmessage = (e) => {
      let m: ServerMessage
      try {
        m = JSON.parse(e.data) as ServerMessage
      } catch (err) {
        console.error('[data] backend traffic: unparsable message', String(e.data).slice(0, 300), err)
        return
      }
      switch (m.type) {
        case 'snapshot':
          // Most TLD lanes never report (state 9). Showing them buries the live ones under grey dots,
          // so only lights with a real state are registered; silent ones join on their first change.
          setTrafficSignals(m.points.filter((p) => decodePhase(p.value) !== 'unknown').map(toSignal))
          break
        case 'update': {
          if (decodePhase(m.point.value) === 'unknown') break
          if (!getSignalById(m.point.id)) {
            setTrafficSignals([toSignal(m.point)])
            if (m.prev === null) break
          }
          emitPhaseChange({
            id: m.point.id,
            phase: decodePhase(m.point.value),
            prev: decodePhase(m.prev),
            ts: Date.parse(m.point.updatedAt) || Date.now(),
          })
          break
        }
        case 'error':
          console.warn('[data] backend:', m.message)
          break
      }
    }
    ws.onerror = () => console.error(`[data] backend traffic websocket error (${WS_URL})`)
    ws.onclose = (e) => {
      console.warn(`[data] backend traffic disconnected (code ${e.code}${e.reason ? `: ${e.reason}` : ''}), retrying in ${retryMs} ms`)
      setTimeout(connect, retryMs)
      retryMs = Math.min(retryMs * 2, 15_000)
    }
  }

  // Resubscribe when the map settles somewhere new.
  let lastBounds: Bounds | null = null
  viewport.subscribe((s) => {
    if (s.bounds === lastBounds) return
    lastBounds = s.bounds
    clearTimeout(timer)
    timer = setTimeout(subscribe, RESUBSCRIBE_DEBOUNCE_MS)
  })

  connect()
}
