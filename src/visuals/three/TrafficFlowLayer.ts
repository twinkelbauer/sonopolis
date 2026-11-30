import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl'
import { MercatorCoordinate } from 'maplibre-gl'
import * as THREE from 'three'
import { carLoad, getCarCounters, onCarsChanged, type CarCounter } from '../../core/cars'

/**
 * Long-exposure city traffic: light streaks flowing along the real streets of the basemap,
 * cool white one way, magenta tail lights the other. Drawn with three.js as a MapLibre
 * custom layer (shares the map's WebGL context and camera), below the labels.
 *
 * Density and speed per street come from the nearest car counting station (core/cars):
 * busy streets are packed and slower, quiet ones sparse and fast.
 *
 * Performance: one draw call. Road geometry is rebuilt only after the camera settles or
 * new tiles load; all motion runs in the shader from uTime.
 */

const VERT = /* glsl */ `
  uniform mat4 uMatrix;
  uniform vec2 uViewport;
  uniform float uHalfWidth;
  attribute vec2 aPos;
  attribute vec2 aOther;
  attribute float aSide;
  attribute float aEnd;
  attribute float aDist;
  attribute float aLoad;
  attribute float aSeed;
  attribute float aWidth;
  varying float vSide;
  varying float vDist;
  varying float vLoad;
  varying float vSeed;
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
  }
`

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFade;
  uniform float uBright;
  uniform float uPxPerMeter;
  varying float vSide;
  varying float vDist;
  varying float vLoad;
  varying float vSeed;

  const float SPACING = 26.0; // meters between car slots

  float hash(float x) { return fract(sin(x * 12.9898 + vSeed * 78.233) * 43758.5453); }

  // One lane: comet streaks moving along the road, head bright, tail fading.
  float lane(float dir, float speed) {
    float p = (vDist - dir * uTime * speed) / SPACING;
    float cell = floor(p);
    float f = fract(p);
    float g = dir > 0.0 ? 1.0 - f : f; // distance behind the head
    float on = step(hash(cell + dir * 517.0), 0.12 + 0.8 * vLoad);
    float streak = exp(-g * 2.6) * 0.8 + exp(-g * 30.0) * 1.4;
    // Zoomed out the slots shrink below a few pixels: blend to their average to avoid shimmer.
    float avg = (0.12 + 0.8 * vLoad) * 0.25;
    float sharp = smoothstep(2.5, 9.0, SPACING * uPxPerMeter);
    return mix(avg, on * streak, sharp);
  }

  void main() {
    float lv = abs(vSide);
    float edge = smoothstep(1.0, 0.7, lv);
    // Busy streets crawl, quiet ones flow.
    float speed = mix(15.0, 6.0, vLoad) * (0.85 + 0.3 * vSeed);

    // Lights run in a thin core per lane (lv ~ 0.2) with a soft bloom around it.
    float off = lv - 0.2;
    float laneShape = exp(-off * off / 0.004) * 1.6 + exp(-off * off / 0.05) * 0.45;
    float fwd = vSide > 0.0 ? lane(1.0, speed) : 0.0;
    float back = vSide < 0.0 ? lane(-1.0, speed) : 0.0;

    vec3 head = vec3(0.85, 0.95, 1.0);
    vec3 tail = vec3(1.0, 0.28, 0.62);
    vec3 rgb = (head * fwd + tail * back) * laneShape;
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
/** Load on streets with no counting station nearby. */
const BASE_LOAD = 0.12
/** How far a station's count reaches along the streets, meters. */
const STATION_REACH = 350

const M_PER_DEG_LAT = 110_540

function hashSeed(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % 1000) / 1000
}

/** Grid lookup: load (0..1) at a point from nearby car counting stations. */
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
    return BASE_LOAD + (1 - BASE_LOAD) * best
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

  const uniforms = {
    uMatrix: { value: new THREE.Matrix4() },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uHalfWidth: { value: 3 },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uBright: { value: 1 },
    uPxPerMeter: { value: 1 },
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
        const l = loadAt(mid[0], mid[1])
        const sd = hashSeed(`${f.id ?? ''}:${line[0][0].toFixed(5)},${line[0][1].toFixed(5)}`)
        let d = 0
        let a = merc(line[0])
        for (let i = 1; i < line.length && segs < MAX_SEGMENTS; i++) {
          const b = merc(line[i])
          const dx = (line[i][0] - line[i - 1][0]) * kx
          const dy = (line[i][1] - line[i - 1][1]) * M_PER_DEG_LAT
          const d1 = d + Math.hypot(dx, dy)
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
            }
          }
          index.push(base, base + 1, base + 3, base, base + 3, base + 2)
          segs++
          d = d1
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
  let offCars = () => {}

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
      offCars = onCarsChanged(schedule)
      schedule()
    },

    onRemove() {
      clearTimeout(timer)
      map.off('moveend', schedule)
      map.off('sourcedata', onSourceData)
      offCars()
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
      uniforms.uHalfWidth.value = Math.min(12, Math.max(1.4, 3.2 * Math.pow(2, (zoom - 15) * 0.8))) * dpr
      // MapLibre uses 512 px tiles: 78271.5 m/px at zoom 0 on the equator.
      const lat = map.getCenter().lat
      uniforms.uPxPerMeter.value = (Math.pow(2, zoom) * dpr) / (78271.5 * Math.cos((lat * Math.PI) / 180))
      uniforms.uTime.value = ((performance.now() - t0) / 1000) % 3600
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
