import { carLoad, getCarCounters, onCarsChanged, type CarCounter } from '../../core/cars'
import { getSignal } from '../../core/signalBus'
import { SIGNAL_NAMES } from '../../core/signals'
import { getSignalById, onPhaseChange, type Phase, type SignalKind } from '../../core/traffic'
import { MAX_AUDIBLE, screenPosition, viewport } from '../../core/viewport'

/**
 * Control sources for modulator devices, read from the map data in core/.
 * `level` sources return 0..1. `trigger` sources return a hit counter; the Signal device turns each
 * increment into an envelope. Add a source = add one entry to SOURCES (the "group:" prefix sorts the menu).
 *
 * Most sources only look at what is on screen, so panning and zooming the map changes the sound.
 */
export interface ModSource {
  kind: 'level' | 'trigger'
  read(): number
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const level = (read: () => number): ModSource => ({ kind: 'level', read })
const trigger = (read: () => number): ModSource => ({ kind: 'trigger', read })

/** Rough Hamburg extent, for the map position sources. */
const CITY = { west: 9.75, east: 10.3, south: 53.42, north: 53.72 }
/** Zoom range mapped to 0..1 (whole city → single crossing). */
const ZOOM_MIN = 10
const ZOOM_MAX = 18

// --- viewport ---

const vp = () => viewport.getState()

// --- cars (counting stations in view) ---

let cityLoad = 0
onCarsChanged((list) => (cityLoad = mean(list.map((c) => carLoad(c.count)))))

/** Stations inside the current bounds. Cached per bounds/list so several Signal devices share the work. */
let viewCache: { bounds: unknown; list: unknown; cars: CarCounter[] } = { bounds: null, list: null, cars: [] }
function carsInBounds(): CarCounter[] | null {
  const b = vp().bounds
  if (!b) return null
  const list = getCarCounters()
  if (viewCache.bounds !== b || viewCache.list !== list) {
    const [w, s, e, n] = b
    viewCache = { bounds: b, list, cars: list.filter((c) => c.lon >= w && c.lon <= e && c.lat >= s && c.lat <= n) }
  }
  return viewCache.cars
}

const carsInView = () => {
  const cars = carsInBounds()
  return cars ? mean(cars.map((c) => carLoad(c.count))) : cityLoad
}

const carsBusiest = () => Math.max(0, ...(carsInBounds() ?? []).map((c) => carLoad(c.count)))

/** Spread of loads in view: 0 = all streets alike, 1 = quiet and busy streets side by side. */
const carsContrast = () => {
  const loads = (carsInBounds() ?? []).map((c) => carLoad(c.count))
  if (loads.length < 2) return 0
  const m = mean(loads)
  return clamp01(Math.sqrt(mean(loads.map((l) => (l - m) ** 2))) * 3)
}

/** Load of the station closest to the screen center: changes as you pan across streets. */
const carsAtCenter = () => {
  const [lon, lat] = vp().center
  let best: CarCounter | null = null
  let bestD = Infinity
  for (const c of getCarCounters()) {
    const d = (c.lon - lon) ** 2 + ((c.lat - lat) * 1.7) ** 2
    if (d < bestD) {
      bestD = d
      best = c
    }
  }
  return best ? carLoad(best.count) : 0
}

const carStations = () => clamp01((carsInBounds()?.length ?? 0) / 40)

// --- traffic lights (only lights currently on screen count) ---

function share(match: (phase: Phase, kind: SignalKind) => boolean, kind?: SignalKind) {
  const lights = vp()
    .visibleIds.map(getSignalById)
    .filter((s) => s && (!kind || s.kind === kind))
  if (!lights.length) return 0
  return lights.filter((s) => match(s!.phase, s!.kind)).length / lights.length
}

/** Leaky counter of visible phase changes: time constant TAU, FULL_RATE changes/s reads as 1. */
const TAU = 2
const FULL_RATE = 10
let activity = 0
let activityAt = performance.now()

function decayActivity() {
  const now = performance.now()
  activity *= Math.exp(-(now - activityAt) / 1000 / TAU)
  activityAt = now
}

/** Hit counters per trigger source name. */
const hits: Record<string, number> = {}
const hit = (name: string) => (hits[name] = (hits[name] ?? 0) + 1)

/** Sample-and-hold values of the most recent visible change. */
const last = { x: 0.5, y: 0.5, center: 0, pitch: 0, held: 0 }
/** When each light last changed, to measure how long a phase was held. */
const changedAt = new Map<string, number>()
/** Phase durations of 60 s and more read as 1. */
const HOLD_FULL_MS = 60_000

/** Stable 0..1 per light id (FNV-1a), same as the bells' pitch hash. */
function hash01(id: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return (h >>> 0) / 0xffffffff
}

onPhaseChange((e) => {
  if (!vp().visibleIds.includes(e.id)) return
  decayActivity()
  activity += 1

  const now = performance.now()
  const prevAt = changedAt.get(e.id)
  changedAt.set(e.id, now)
  if (prevAt !== undefined) last.held = clamp01((now - prevAt) / HOLD_FULL_MS)

  const s = getSignalById(e.id)
  const pos = s && screenPosition(s.lon, s.lat)
  if (pos) {
    last.x = clamp01((pos.x + 1) / 2)
    last.y = clamp01(1 - (pos.y + 1) / 2)
    last.center = clamp01(1 - Math.hypot(pos.x, pos.y) / Math.SQRT2)
  }
  last.pitch = hash01(e.id)

  hit('lights: any change')
  if (e.phase === 'green' || e.phase === 'red') hit('lights: hit')
  if (e.phase === 'green') hit('lights: green hit')
  if (e.phase === 'red') hit('lights: red hit')
  if (s?.kind === 'car') hit('lights: car hit')
  if (s?.kind === 'bike') hit('lights: bike hit')
  if (s?.kind === 'pedestrian') hit('lights: walk hit')
})

const hitSource = (name: string) => trigger(() => hits[name] ?? 0)

// --- clock ---

const dayFraction = () => {
  const d = new Date()
  return (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400
}

export const SOURCES: Record<string, ModSource> = {
  // map: where you look
  'map: zoom': level(() => clamp01((vp().zoom - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN))),
  'map: west → east': level(() => clamp01((vp().center[0] - CITY.west) / (CITY.east - CITY.west))),
  'map: south → north': level(() => clamp01((vp().center[1] - CITY.south) / (CITY.north - CITY.south))),
  'map: lights in view': level(() => clamp01(vp().visibleIds.length / MAX_AUDIBLE)),
  'map: audible': level(() => (vp().audible ? 1 : 0)),

  // traffic lights on screen: levels
  'lights: green': level(() => share((p) => p === 'green')),
  'lights: red': level(() => share((p) => p === 'red' || p === 'redAmber')),
  'lights: amber': level(() => share((p) => p === 'amber' || p === 'redAmber')),
  'lights: car green': level(() => share((p) => p === 'green', 'car')),
  'lights: bike green': level(() => share((p) => p === 'green', 'bike')),
  'lights: walk green': level(() => share((p) => p === 'green', 'pedestrian')),
  'lights: activity': level(() => {
    decayActivity()
    return clamp01(activity / (FULL_RATE * TAU))
  }),
  // sample and hold: jump on every visible change
  'lights: last x': level(() => last.x),
  'lights: last y': level(() => last.y),
  'lights: last near center': level(() => last.center),
  'lights: last random': level(() => last.pitch),
  'lights: last phase length': level(() => last.held),

  // traffic lights on screen: triggers
  ...Object.fromEntries(
    [
      'lights: hit',
      'lights: green hit',
      'lights: red hit',
      'lights: any change',
      'lights: car hit',
      'lights: bike hit',
      'lights: walk hit',
    ].map((n) => [n, hitSource(n)]),
  ),

  // car counting stations
  'cars: in view': level(carsInView),
  'cars: busiest in view': level(carsBusiest),
  'cars: contrast in view': level(carsContrast),
  'cars: at center': level(carsAtCenter),
  'cars: stations in view': level(carStations),
  'cars: city': level(() => cityLoad),

  // global signal bus
  ...Object.fromEntries(SIGNAL_NAMES.map((n) => [`bus: ${n}`, level(() => getSignal(n))])),

  'time: of day': level(dayFraction),
}

export const SOURCE_NAMES = Object.keys(SOURCES)
