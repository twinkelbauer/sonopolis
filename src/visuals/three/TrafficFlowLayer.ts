import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl'
import { MercatorCoordinate } from 'maplibre-gl'
import * as THREE from 'three'
import { carLoad, getCarCounters, onCarsChanged, type CarCounter } from '../../core/cars'
import { getTrafficSignals, onPhaseChange, onSignalsChanged, type Phase, type TrafficSignal } from '../../core/traffic'

/**
 * Long-exposure city traffic: light streaks flowing along the real streets of the basemap,
 * cool white one way, magenta tail lights the other. Drawn with three.js as a MapLibre
 * custom layer (shares the map's WebGL context and camera), below the labels.
 *
 * Density and speed per street come from the road class (motorway → residential, CLASS_LOAD) plus the
 * nearest car counting station (core/cars): busy streets are packed and slower, quiet ones sparse and fast.
 *
 * Cars stop at red lights: each road end is matched to the nearest car traffic light, and a
 * small texture holds every light's last red/green switch time, which the shader reads.
 *
 * Performance: one draw call. Road geometry is rebuilt only after the camera settles or
 * new tiles load; all motion runs in the shader from uTime.
 */

const VERT = /* glsl */ `
  uniform mat4 uMatrix;
  uniform vec2 uViewport;
  uniform float uHalfWidth;
  uniform sampler2D uSigTex;
  uniform vec2 uSigTexSize;
  attribute vec2 aPos;
  attribute vec2 aOther;
  attribute float aSide;
  attribute float aEnd;
  attribute float aDist;
  attribute float aLoad;
  attribute float aSeed;
  attribute float aWidth;
  // Stop lines of this road: (dist forward, signal index, dist backward, signal index), index -1 = none
  attribute vec4 aStop;
  varying float vSide;
  varying float vDist;
  varying float vLoad;
  varying float vSeed;
  varying vec4 vStop; // dist F, has F, dist B, has B
  varying vec4 vSig;  // red since F, green since F, red since B, green since B (seconds)

  vec2 sigTimes(float idx) {
    if (idx < 0.0) return vec2(-1e5);
    vec2 uv = (vec2(mod(idx, uSigTexSize.x), floor(idx / uSigTexSize.x)) + 0.5) / uSigTexSize;
    return texture2D(uSigTex, uv).rg;
  }

  void main() {
    vec4 clip = uMatrix * vec4(aPos, 0.0, 1.0);
    vec4 other = uMatrix * vec4(aOther, 0.0, 1.0);
    vec2 s0 = clip.xy / clip.w * uViewport;
    vec2 s1 = other.xy / other.w * uViewport;
    vec2 d = s1 - s0;
    d = length(d) > 1e-6 ? normalize(d) : vec2(1.0, 0.0);
    if (aEnd > 0.5) d = -d; // always A->B, so both ends share one normal
    vec2 n = vec2(-d.y, d.x);
    // Quad is wider than the road so each light can bloom.
    float w = uHalfWidth * aWidth * 2.4;
    // Widen sideways and overlap a little along the road to hide joints.
    vec2 off = n * aSide * w + d * (aEnd > 0.5 ? 1.0 : -1.0) * w * 0.5;
    clip.xy += off * 2.0 / uViewport * clip.w;
    gl_Position = clip;
    vSide = aSide;
    vDist = aDist;
    vLoad = aLoad;
    vSeed = aSeed;
    vStop = vec4(aStop.x, aStop.y >= 0.0 ? 1.0 : 0.0, aStop.z, aStop.w >= 0.0 ? 1.0 : 0.0);
    vSig = vec4(sigTimes(aStop.y), sigTimes(aStop.w));
  }
`

/*
 * Car model (per lane, in meters along the direction of travel, u):
 *  - Car k drives freely at u = k*S + jitter + v*t.
 *  - A light turns red at tr and green at tg. Cars reaching the stop line s0 during red
 *    queue bumper to bumper (GAP apart): car k stops at s0 - (kFirst - k)*GAP.
 *  - On green the queue pulls away together, accelerating over TACC seconds. Cars that
 *    catch up with the departing queue tag along behind it instead of driving through it.
 * Everything is a closed-form function of time, so each fragment only checks a few cars.
 */
const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFade;
  uniform float uBright;
  uniform float uPxPerMeter;
  varying float vSide;
  varying float vDist;
  varying float vLoad;
  varying float vSeed;
  varying vec4 vStop;
  varying vec4 vSig;

  const float GAP = 7.5;  // queue spacing, meters
  const float TACC = 2.5; // seconds to reach full speed on green

  float hash(float x) { return fract(sin(x * 12.9898 + vSeed * 78.233) * 43758.5453); }

  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }

  // Distance covered t seconds after green, accelerating from standstill.
  float depart(float t, float v) {
    if (t <= 0.0) return 0.0;
    return t < TACC ? v * t * t / (2.0 * TACC) : v * (t - TACC * 0.5);
  }

  // Lane state shared by all cars of one fragment.
  float S, V, S0, TR, TG, KFIRST, KLAST, DEP, LANE;
  bool HAS;

  // Position (x) and speed factor (y, 0 = standing) of car k.
  vec2 car(float k) {
    float free = k * S + hash(k + LANE * 517.0) * 0.35 * S + V * uTime;
    if (!HAS || k > KFIRST || k < KLAST) return vec2(free, 1.0);
    float q = S0 - (KFIRST - k) * GAP + DEP;
    float x = smin(free, q, 4.0);
    float go = uTime > TG ? clamp((uTime - TG) / TACC, 0.0, 1.0) : 0.0;
    return vec2(x, max(smoothstep(0.0, 15.0, q - free), go));
  }

  // Brightness of car k at u: bright head, tail that grows with speed.
  vec2 shade(float k, float u) {
    vec2 c = car(k);
    float gap = c.x - u; // > 0: u is behind the head
    float headW = max(2.0 / uPxPerMeter, 1.2);
    float head = exp(-(gap * gap) / (headW * headW)) * 1.4;
    float tailLen = mix(1.0, 14.0, c.y);
    float tail = gap >= 0.0 ? exp(-gap / tailLen * 2.5) * 0.8 : 0.0;
    // Standing cars glow a bit brighter (brake lights).
    return vec2((head + tail) * mix(1.15, 1.0, c.y), c.y);
  }

  // Returns (brightness, speed factor of the brightest car).
  vec2 lane(float dir) {
    LANE = dir;
    float u = dir * vDist;
    S = mix(140.0, 20.0, vLoad); // car spacing in m: side streets sparse, main roads packed
    V = mix(15.0, 6.0, vLoad) * (0.85 + 0.3 * vSeed);
    HAS = dir > 0.0 ? vStop.y > 0.5 : vStop.w > 0.5;
    S0 = dir > 0.0 ? vStop.x : -vStop.z;
    TR = dir > 0.0 ? vSig.x : vSig.z;
    TG = dir > 0.0 ? vSig.y : vSig.w;
    // Cars arriving between tr and tstar end up in the queue (tstar: the queue tail clears the line).
    float tstar = (TG - TR * GAP / S) / (1.0 - GAP / S);
    KFIRST = floor((S0 - V * TR) / S);
    KLAST = ceil((S0 - V * tstar) / S);
    DEP = depart(uTime - TG, V);

    vec2 best = vec2(0.0, 1.0);
    float kf = floor((u - V * uTime) / S);
    for (int i = 0; i < 3; i++) {
      vec2 c = shade(kf + float(i), u);
      if (c.x > best.x) best = c;
    }
    if (HAS) {
      float kq = ceil(KFIRST - (S0 + DEP - u) / GAP);
      for (int i = -1; i < 2; i++) {
        vec2 c = shade(kq + float(i), u);
        if (c.x > best.x) best = c;
      }
    }
    // Zoomed out the cars shrink below a few pixels: blend to their average to avoid shimmer.
    float sharp = smoothstep(2.5, 9.0, S * uPxPerMeter);
    return vec2(mix(9.0 / S, best.x, sharp), best.y);
  }

  void main() {
    float lv = abs(vSide);
    float edge = smoothstep(1.0, 0.7, lv);

    // Lights run in a thin core per lane (lv ~ 0.2) with a soft bloom around it.
    float off = lv - 0.2;
    float laneShape = exp(-off * off / 0.004) * 1.3 + exp(-off * off / 0.05) * 0.22;
    vec2 c = lane(vSide > 0.0 ? 1.0 : -1.0);

    vec3 laneCol = vSide > 0.0 ? vec3(0.85, 0.95, 1.0) : vec3(1.0, 0.28, 0.62);
    vec3 brake = vec3(1.0, 0.16, 0.12);
    vec3 rgb = mix(brake, laneCol, c.y) * c.x * laneShape;
    // Faint street glow so empty roads still read as part of the flow.
    rgb += vec3(0.25, 0.45, 1.0) * 0.09 * (0.4 + vLoad) * exp(-lv * lv * 14.0);

    float a = uFade * uBright * edge;
    gl_FragColor = vec4(rgb * a, 1.0);
  }
`

/** Zoom range where the flow fades in. */
const FADE_START = 12.5
const FADE_END = 13.5
const fadeOf = (zoom: number) => {
  const t = Math.min(1, Math.max(0, (zoom - FADE_START) / (FADE_END - FADE_START)))
  return t * t * (3 - 2 * t)
}

const ROAD_WIDTH: Record<string, number> = { highway: 1.5, major_road: 1.0, minor_road: 0.6 }
const MAX_SEGMENTS = 90_000
/**
 * Base load by road class (basemap `kind_detail`), so big roads carry many cars and side streets few.
 * Counting stations add on top. Around Wandsbek the tiles hold mostly residential (~60%), then
 * tertiary, secondary and primary roads, and the odd motorway.
 */
const CLASS_LOAD: Record<string, number> = {
  motorway: 0.75,
  trunk: 0.65,
  primary: 0.5,
  secondary: 0.35,
  tertiary: 0.22,
  motorway_link: 0.45,
  trunk_link: 0.4,
  primary_link: 0.3,
  secondary_link: 0.22,
  tertiary_link: 0.15,
  unclassified: 0.07,
  residential: 0.05,
}
/** Fallback by `kind` when `kind_detail` is unknown. */
const KIND_LOAD: Record<string, number> = { highway: 0.65, major_road: 0.3, minor_road: 0.05 }
/** Counting stations sit on main roads; on minor roads their count only partly applies. */
const MINOR_STATION_SHARE = 0.3
/** Per-street variation of the load, ± this share, so streets of one class don't look identical. */
const LOAD_JITTER = 0.2
/** How far a station's count reaches along the streets, meters. */
const STATION_REACH = 350

const M_PER_DEG_LAT = 110_540

/** Phases where cars wait at the stop line. */
const STOP_PHASES = new Set<Phase>(['red', 'redAmber', 'amber'])
/** A traffic light controls a road if it is this close to it, meters. */
const STOP_REACH = 18
/** Signal state texture width (height grows with the number of signals). */
const SIG_TEX_W = 256
/** "Never" in the shader clock, seconds. */
const NEVER_RED = -1e5
const NOT_YET_GREEN = 1e6

/** Grid of car traffic lights, for matching them to road segments. */
function makeSignalGrid(list: TrafficSignal[], index: Map<string, number>) {
  const cell = 0.002 // ~130 m lon, ~220 m lat
  const grid = new Map<string, { lon: number; lat: number; idx: number }[]>()
  for (const s of list) {
    if (s.kind !== 'car' && s.kind !== 'other') continue
    const idx = index.get(s.id)
    if (idx === undefined) continue
    const k = `${Math.floor(s.lon / cell)},${Math.floor(s.lat / cell)}`
    const entry = { lon: s.lon, lat: s.lat, idx }
    const l = grid.get(k)
    if (l) l.push(entry)
    else grid.set(k, [entry])
  }
  return (lon: number, lat: number) => {
    const gx = Math.floor(lon / cell)
    const gy = Math.floor(lat / cell)
    const out: { lon: number; lat: number; idx: number }[] = []
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) out.push(...(grid.get(`${x},${y}`) ?? []))
    return out
  }
}

/**
 * Stop lines for one road line: the light nearest the far end applies to traffic driving
 * forward (towards increasing distance), the one nearest the start to traffic driving back.
 * Lights in the middle third apply to both directions (e.g. pedestrian crossings).
 * Returns [distF, idxF, distB, idxB], index -1 for none.
 */
function findStops(
  line: number[][],
  cum: number[],
  kx: number,
  near: ReturnType<typeof makeSignalGrid>,
): [number, number, number, number] {
  const hits: { along: number; perp: number; idx: number }[] = []
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]
    const [bx, by] = line[i]
    const sx = (bx - ax) * kx
    const sy = (by - ay) * M_PER_DEG_LAT
    const len2 = sx * sx + sy * sy
    if (len2 === 0) continue
    const seen = new Set<number>()
    for (const c of [...near(ax, ay), ...near(bx, by)]) {
      if (seen.has(c.idx)) continue
      seen.add(c.idx)
      const px = (c.lon - ax) * kx
      const py = (c.lat - ay) * M_PER_DEG_LAT
      const t = Math.min(1, Math.max(0, (px * sx + py * sy) / len2))
      const perp = Math.hypot(px - t * sx, py - t * sy)
      if (perp < STOP_REACH) hits.push({ along: cum[i - 1] + t * Math.sqrt(len2), perp, idx: c.idx })
    }
  }
  const L = cum[cum.length - 1]
  // Among lights at the chosen end (within 15 m of the extreme one), take the closest to the road.
  const pick = (cands: typeof hits, extreme: number) =>
    cands.filter((h) => Math.abs(h.along - extreme) < 15).sort((a, b) => a.perp - b.perp)[0]
  const fwd = hits.filter((h) => h.along >= 0.35 * L)
  const back = hits.filter((h) => h.along <= 0.65 * L)
  const f = fwd.length ? pick(fwd, Math.max(...fwd.map((h) => h.along))) : undefined
  const b = back.length ? pick(back, Math.min(...back.map((h) => h.along))) : undefined
  return [f?.along ?? 0, f?.idx ?? -1, b?.along ?? 0, b?.idx ?? -1]
}

function hashSeed(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % 1000) / 1000
}

/** Grid lookup: station load (0..1) at a point from nearby car counting stations, 0 with none nearby. */
function makeLoadLookup(cars: CarCounter[]) {
  const cell = 0.01 // ~700 m in lon, ~1.1 km in lat; enough for a 350 m reach
  const grid = new Map<string, CarCounter[]>()
  for (const c of cars) {
    const k = `${Math.floor(c.lon / cell)},${Math.floor(c.lat / cell)}`
    const list = grid.get(k)
    if (list) list.push(c)
    else grid.set(k, [c])
  }
  return (lon: number, lat: number) => {
    const gx = Math.floor(lon / cell)
    const gy = Math.floor(lat / cell)
    const kx = Math.cos((lat * Math.PI) / 180) * M_PER_DEG_LAT
    let best = 0
    for (let x = gx - 1; x <= gx + 1; x++)
      for (let y = gy - 1; y <= gy + 1; y++)
        for (const c of grid.get(`${x},${y}`) ?? []) {
          const dx = (c.lon - lon) * kx
          const dy = (c.lat - lat) * M_PER_DEG_LAT
          const w = Math.exp(-(dx * dx + dy * dy) / (2 * STATION_REACH * STATION_REACH))
          best = Math.max(best, carLoad(c.count) * w)
        }
    return best
  }
}

export interface TrafficFlowSettings {
  enabled: boolean
  /** Brightness multiplier (debug panel) */
  brightness: number
}

export function createTrafficFlowLayer(settings: TrafficFlowSettings): CustomLayerInterface {
  let map: MlMap
  let renderer: THREE.WebGLRenderer
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const t0 = performance.now()
  const seconds = () => (performance.now() - t0) / 1000

  // Signal state texture: per light (red since, green since) in seconds of the shader clock.
  let sigIndex = new Map<string, number>()
  let sigData = new Float32Array(4)
  let sigTex = new THREE.DataTexture(sigData, 1, 1, THREE.RGBAFormat, THREE.FloatType)

  function rebuildSignals(list: TrafficSignal[]) {
    sigIndex = new Map(list.map((s, i) => [s.id, i]))
    const h = Math.max(1, Math.ceil(list.length / SIG_TEX_W))
    sigData = new Float32Array(SIG_TEX_W * h * 4)
    const now = seconds()
    list.forEach((s, i) => {
      // Lights already red get a short existing queue; the rest start free flowing.
      const red = STOP_PHASES.has(s.phase)
      sigData[i * 4] = red ? now - 8 : NEVER_RED
      sigData[i * 4 + 1] = red ? NOT_YET_GREEN : NEVER_RED
    })
    sigTex.dispose()
    sigTex = new THREE.DataTexture(sigData, SIG_TEX_W, h, THREE.RGBAFormat, THREE.FloatType)
    sigTex.needsUpdate = true
    uniforms.uSigTex.value = sigTex
    uniforms.uSigTexSize.value.set(SIG_TEX_W, h)
  }

  const uniforms = {
    uMatrix: { value: new THREE.Matrix4() },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uHalfWidth: { value: 3 },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uBright: { value: 1 },
    uPxPerMeter: { value: 1 },
    uSigTex: { value: sigTex as THREE.Texture },
    uSigTexSize: { value: new THREE.Vector2(1, 1) },
  }
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
  })

  let mesh: THREE.Mesh | null = null
  let origin = new MercatorCoordinate(0, 0, 0)
  let timer = 0
  const relMatrix = new THREE.Matrix4()
  const translate = new THREE.Matrix4()

  function rebuild() {
    if (mesh) {
      scene.remove(mesh)
      mesh.geometry.dispose()
      mesh = null
    }
    const zoom = map.getZoom()
    if (!settings.enabled || fadeOf(zoom) <= 0) return

    const minor = zoom >= 14.5
    const features = map.querySourceFeatures('protomaps', { sourceLayer: 'roads' })
    const loadAt = makeLoadLookup(getCarCounters())
    const signalsNear = makeSignalGrid(getTrafficSignals(), sigIndex)
    const center = map.getCenter()
    origin = MercatorCoordinate.fromLngLat(center)

    const pos: number[] = []
    const other: number[] = []
    const side: number[] = []
    const end: number[] = []
    const dist: number[] = []
    const load: number[] = []
    const seed: number[] = []
    const width: number[] = []
    const stop: number[] = []
    const index: number[] = []
    let segs = 0

    const kx = Math.cos((center.lat * Math.PI) / 180) * M_PER_DEG_LAT
    const merc = (p: number[]) => {
      const m = MercatorCoordinate.fromLngLat([p[0], p[1]])
      return [m.x - origin.x, m.y - origin.y]
    }

    for (const f of features) {
      if (segs >= MAX_SEGMENTS) break
      const p = f.properties
      const w = ROAD_WIDTH[p.kind]
      if (!w || p.is_tunnel || p.kind_detail === 'service') continue
      if (p.kind === 'minor_road' && !minor) continue
      const g = f.geometry
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []

      for (const line of lines) {
        if (line.length < 2) continue
        const mid = line[line.length >> 1]
        const sd = hashSeed(`${f.id ?? ''}:${line[0][0].toFixed(5)},${line[0][1].toFixed(5)}`)
        const base = CLASS_LOAD[p.kind_detail] ?? KIND_LOAD[p.kind] ?? 0.1
        const station = loadAt(mid[0], mid[1]) * (p.kind === 'minor_road' ? MINOR_STATION_SHARE : 1)
        const l = Math.min(1, (base + (1 - base) * station) * (1 - LOAD_JITTER + 2 * LOAD_JITTER * sd))
        const cum = [0]
        for (let i = 1; i < line.length; i++) {
          const dx = (line[i][0] - line[i - 1][0]) * kx
          const dy = (line[i][1] - line[i - 1][1]) * M_PER_DEG_LAT
          cum.push(cum[i - 1] + Math.hypot(dx, dy))
        }
        const stops = findStops(line, cum, kx, signalsNear)
        let a = merc(line[0])
        for (let i = 1; i < line.length && segs < MAX_SEGMENTS; i++) {
          const b = merc(line[i])
          const d = cum[i - 1]
          const d1 = cum[i]
          const base = segs * 4
          // A-left, A-right, B-left, B-right
          for (const [pt, ot, e, dd] of [
            [a, b, 0, d],
            [b, a, 1, d1],
          ] as const) {
            for (const s of [-1, 1]) {
              pos.push(pt[0], pt[1])
              other.push(ot[0], ot[1])
              side.push(s)
              end.push(e)
              dist.push(dd)
              load.push(l)
              seed.push(sd)
              width.push(w)
              stop.push(...stops)
            }
          }
          index.push(base, base + 1, base + 3, base, base + 3, base + 2)
          segs++
          a = b
        }
      }
    }
    if (!segs) return

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('aPos', new THREE.Float32BufferAttribute(pos, 2))
    geo.setAttribute('aOther', new THREE.Float32BufferAttribute(other, 2))
    geo.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1))
    geo.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 1))
    geo.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1))
    geo.setAttribute('aLoad', new THREE.Float32BufferAttribute(load, 1))
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1))
    geo.setAttribute('aWidth', new THREE.Float32BufferAttribute(width, 1))
    geo.setAttribute('aStop', new THREE.Float32BufferAttribute(stop, 4))
    // three needs a 'position' attribute to count vertices.
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 2) * 3), 3))
    geo.setIndex(index)
    mesh = new THREE.Mesh(geo, material)
    mesh.frustumCulled = false
    scene.add(mesh)
    map.triggerRepaint()
  }

  const schedule = () => {
    clearTimeout(timer)
    timer = window.setTimeout(rebuild, 250)
  }
  const onSourceData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
    if (e.sourceId === 'protomaps' && e.isSourceLoaded) schedule()
  }
  const offs: Array<() => void> = []

  return {
    id: 'three-traffic-flow',
    type: 'custom',
    renderingMode: '2d',

    onAdd(m, gl) {
      map = m
      renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext })
      renderer.autoClear = false
      map.on('moveend', schedule)
      map.on('sourcedata', onSourceData)
      offs.push(onCarsChanged(schedule))
      rebuildSignals(getTrafficSignals())
      offs.push(
        onSignalsChanged((list) => {
          rebuildSignals(list)
          schedule()
        }),
      )
      offs.push(
        onPhaseChange((e) => {
          const i = sigIndex.get(e.id)
          if (i === undefined) return
          const stopNow = STOP_PHASES.has(e.phase)
          const stopBefore = STOP_PHASES.has(e.prev)
          if (stopNow === stopBefore) return
          const now = seconds()
          if (stopNow) {
            sigData[i * 4] = now
            sigData[i * 4 + 1] = NOT_YET_GREEN
          } else {
            sigData[i * 4 + 1] = now
          }
          sigTex.needsUpdate = true
        }),
      )
      schedule()
    },

    onRemove() {
      clearTimeout(timer)
      map.off('moveend', schedule)
      map.off('sourcedata', onSourceData)
      offs.forEach((off) => off())
      offs.length = 0
      sigTex.dispose()
      mesh?.geometry.dispose()
      material.dispose()
      renderer.dispose()
    },

    render(_gl, options: CustomRenderMethodInput) {
      const zoom = map.getZoom()
      const fade = fadeOf(zoom)
      if (fade <= 0 || !mesh || !settings.enabled) return

      // mainMatrix: mercator 0..1 -> clip (modelViewProjectionMatrix expects world pixels).
      relMatrix.fromArray(options.defaultProjectionData.mainMatrix as unknown as number[])
      translate.makeTranslation(origin.x, origin.y, 0)
      uniforms.uMatrix.value.multiplyMatrices(relMatrix, translate)

      const canvas = map.getCanvas()
      uniforms.uViewport.value.set(canvas.width, canvas.height)
      const dpr = devicePixelRatio
      uniforms.uHalfWidth.value = Math.min(8, Math.max(1.2, 2.6 * Math.pow(2, (zoom - 15) * 0.65))) * dpr
      // MapLibre uses 512 px tiles: 78271.5 m/px at zoom 0 on the equator.
      const lat = map.getCenter().lat
      uniforms.uPxPerMeter.value = (Math.pow(2, zoom) * dpr) / (78271.5 * Math.cos((lat * Math.PI) / 180))
      uniforms.uTime.value = seconds()
      uniforms.uFade.value = fade
      uniforms.uBright.value = settings.brightness

      renderer.resetState()
      renderer.setViewport(0, 0, canvas.width, canvas.height)
      renderer.render(scene, camera)
      renderer.resetState()

      if (document.visibilityState === 'visible') map.triggerRepaint()
    },
  }
}
