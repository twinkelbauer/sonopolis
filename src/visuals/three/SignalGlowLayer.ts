import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl'
import { MercatorCoordinate } from 'maplibre-gl'
import * as THREE from 'three'
import { getTrafficSignals, onPhaseChange, onSignalsChanged, type Phase, type TrafficSignal } from '../../core/traffic'
import { phaseRgb } from '../map/deck'
import { closeUpMix } from './closeUp'

/**
 * Close-up traffic light glow drawn with three.js inside MapLibre's own WebGL context
 * (a MapLibre custom layer, no extra canvas). Visible only when zoomed in (see closeUp.ts).
 *
 * Performance: one instanced draw call for all signals. Animation (color crossfade,
 * flare ring, breathing) runs entirely in the shader from a per-instance change time,
 * so the CPU only touches one instance per phase change. Positions are stored relative
 * to a local origin (float64 matrix math on the CPU) so they don't jitter at high zoom.
 */

const VERT = /* glsl */ `
  uniform mat4 uMatrix;
  uniform vec2 uViewport;
  uniform float uSize;
  uniform float uStreak;
  attribute vec2 aOffset;
  attribute vec3 aColor;
  attribute vec3 aPrev;
  attribute float aChangedAt;
  attribute float aSeed;
  attribute float aLevel;
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec3 vPrev;
  varying float vChangedAt;
  varying float vSeed;
  varying float vLevel;
  void main() {
    vec4 clip = uMatrix * vec4(aOffset, 0.0, 1.0);
    // Screen-space quad around the projected center, size in pixels,
    // stretched sideways (uStreak) to fit the horizontal light streaks.
    vec2 quad = position.xy * vec2(uStreak, 1.0);
    clip.xy += quad * uSize * 2.0 / uViewport * clip.w;
    gl_Position = clip;
    vUv = quad;
    vColor = aColor;
    vPrev = aPrev;
    vChangedAt = aChangedAt;
    vSeed = aSeed;
    vLevel = aLevel;
  }
`

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFade;
  uniform float uStreak;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec3 vPrev;
  varying float vChangedAt;
  varying float vSeed;
  varying float vLevel;
  void main() {
    float r = length(vUv);
    float age = max(0.0, uTime - vChangedAt);

    // Quick color crossfade from the previous phase, fast enough to land with the light's click.
    vec3 col = mix(vPrev, vColor, smoothstep(0.0, 0.12, age));

    // Gentle per-light breathing so the scene never looks frozen.
    float breath = 0.88 + 0.12 * sin(uTime * 1.4 + vSeed * 6.2831);

    float core = exp(-r * r * 160.0);
    float halo = exp(-r * r * 14.0) * 0.4 + 0.08 / (1.0 + r * r * 120.0);
    float flare = exp(-age * 2.2) * 0.5;
    float ringR = 0.15 + age * 0.9;
    float ring = exp(-pow((r - ringR) * 14.0, 2.0)) * exp(-age * 2.6);

    float edge = smoothstep(1.0, 0.75, r);
    float glow = (halo * breath * (1.0 + 1.6 * flare) + ring * 0.5) * edge;
    vec3 rgb = col * glow + mix(col, vec3(1.0), 0.35) * core * (1.0 + flare);

    // Synthwave lens streaks: a hot thin horizontal line with a soft bloom, two faint
    // parallel scan lines, shimmer running outward, tips shifting to magenta and cyan.
    float ax = abs(vUv.x) / uStreak;
    float len = 0.4 + 0.15 * breath + 0.4 * flare;
    float along = exp(-ax * 3.2 / len) * smoothstep(1.0, 0.8, ax);
    float y = vUv.y;
    float thin = exp(-y * y * 1400.0);
    float bloom = exp(-y * y * 90.0) * 0.1;
    float scan = (exp(-pow((abs(y) - 0.14) * 70.0, 2.0)) * 0.15) * exp(-ax * 7.0 / len);
    float shimmer = 0.85 + 0.15 * sin(ax * 38.0 - uTime * 5.0 + vSeed * 6.2831);
    float streak = (thin * 0.7 + bloom + scan) * along * shimmer;
    vec3 tip = mix(vec3(1.0, 0.18, 0.72), vec3(0.15, 0.9, 1.0), smoothstep(0.25, 0.8, ax));
    vec3 streakCol = mix(mix(col, vec3(1.0), 0.35 * thin), tip, 0.6 * smoothstep(0.05, 0.6, ax));
    rgb += streakCol * streak;
    float a = uFade * vLevel * uIntensity;
    gl_FragColor = vec4(rgb * a, 1.0);
  }
`

const rgb01 = (p: Phase) => phaseRgb(p).map((c) => c / 255) as [number, number, number]
const levelOf = (p: Phase) => (p === 'off' || p === 'unknown' ? 0.35 : 1)

function hashSeed(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) % 1000) / 1000
}

export interface SignalGlowSettings {
  /** Multiplier on the pixel size (debug panel) */
  scale: number
  /** Horizontal streak length, in glow radii (1 = no streaks) */
  streak: number
  /** Overall brightness multiplier */
  intensity: number
}

export function createSignalGlowLayer(settings: SignalGlowSettings): CustomLayerInterface {
  let map: MlMap
  let renderer: THREE.WebGLRenderer
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const t0 = performance.now()
  const seconds = () => (performance.now() - t0) / 1000

  const uniforms = {
    uMatrix: { value: new THREE.Matrix4() },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uSize: { value: 40 },
    uStreak: { value: 4 },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uIntensity: { value: 0.35 },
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
  })

  let mesh: THREE.Mesh | null = null
  let index = new Map<string, number>()
  let origin = new MercatorCoordinate(0, 0, 0)
  let attrs: Record<'color' | 'prev' | 'changedAt' | 'level', THREE.InstancedBufferAttribute> | null = null

  function rebuild(list: TrafficSignal[]) {
    if (mesh) {
      scene.remove(mesh)
      mesh.geometry.dispose()
      mesh = null
    }
    index = new Map()
    attrs = null
    if (list.length === 0) return

    const ref = list[0]
    origin = MercatorCoordinate.fromLngLat([ref.lon, ref.lat])
    const n = list.length
    const offset = new Float32Array(n * 2)
    const color = new Float32Array(n * 3)
    const prev = new Float32Array(n * 3)
    const changedAt = new Float32Array(n).fill(-100)
    const seed = new Float32Array(n)
    const level = new Float32Array(n)
    list.forEach((s, i) => {
      index.set(s.id, i)
      const m = MercatorCoordinate.fromLngLat([s.lon, s.lat])
      offset[i * 2] = m.x - origin.x
      offset[i * 2 + 1] = m.y - origin.y
      const c = rgb01(s.phase)
      color.set(c, i * 3)
      prev.set(c, i * 3)
      seed[i] = hashSeed(s.id)
      level[i] = levelOf(s.phase)
    })

    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offset, 2))
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1))
    attrs = {
      color: new THREE.InstancedBufferAttribute(color, 3).setUsage(THREE.DynamicDrawUsage),
      prev: new THREE.InstancedBufferAttribute(prev, 3).setUsage(THREE.DynamicDrawUsage),
      changedAt: new THREE.InstancedBufferAttribute(changedAt, 1).setUsage(THREE.DynamicDrawUsage),
      level: new THREE.InstancedBufferAttribute(level, 1).setUsage(THREE.DynamicDrawUsage),
    }
    geo.setAttribute('aColor', attrs.color)
    geo.setAttribute('aPrev', attrs.prev)
    geo.setAttribute('aChangedAt', attrs.changedAt)
    geo.setAttribute('aLevel', attrs.level)
    geo.instanceCount = n

    mesh = new THREE.Mesh(geo, material)
    mesh.frustumCulled = false
    scene.add(mesh)
  }

  const offs: Array<() => void> = []
  const relMatrix = new THREE.Matrix4()
  const translate = new THREE.Matrix4()

  return {
    id: 'three-signal-glow',
    type: 'custom',
    renderingMode: '2d',

    onAdd(m, gl) {
      map = m
      renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext })
      renderer.autoClear = false
      rebuild(getTrafficSignals())
      offs.push(onSignalsChanged(rebuild))
      offs.push(
        onPhaseChange((e) => {
          const i = index.get(e.id)
          if (i === undefined || !attrs) return
          const { color, prev, changedAt, level } = attrs
          // Start the crossfade from whatever is currently shown.
          prev.setXYZ(i, color.getX(i), color.getY(i), color.getZ(i))
          color.setXYZ(i, ...rgb01(e.phase))
          changedAt.setX(i, seconds())
          level.setX(i, levelOf(e.phase))
          for (const a of [color, prev, changedAt, level]) {
            a.addUpdateRange(i * a.itemSize, a.itemSize)
            a.needsUpdate = true
          }
          if (closeUpMix(map.getZoom()) > 0) map.triggerRepaint()
        }),
      )
    },

    onRemove() {
      offs.forEach((off) => off())
      offs.length = 0
      mesh?.geometry.dispose()
      material.dispose()
      renderer.dispose()
    },

    render(_gl, options: CustomRenderMethodInput) {
      const zoom = map.getZoom()
      const fade = closeUpMix(zoom)
      if (fade <= 0 || !mesh) return

      // mainMatrix (mercator 0..1 -> clip) times a translation to the local origin, in float64.
      // Not modelViewProjectionMatrix: in MapLibre 5 that one expects world pixels, not mercator 0..1.
      relMatrix.fromArray(options.defaultProjectionData.mainMatrix as unknown as number[])
      translate.makeTranslation(origin.x, origin.y, 0)
      uniforms.uMatrix.value.multiplyMatrices(relMatrix, translate)

      const canvas = map.getCanvas()
      uniforms.uViewport.value.set(canvas.width, canvas.height)
      // Grows as you zoom in; device pixels so it looks the same on retina.
      const px = Math.min(120, 28 * Math.pow(2, (zoom - 16) * 0.45)) * settings.scale * devicePixelRatio
      uniforms.uSize.value = px
      uniforms.uTime.value = seconds()
      uniforms.uFade.value = fade
      uniforms.uIntensity.value = settings.intensity
      uniforms.uStreak.value = Math.max(1, settings.streak)

      renderer.resetState()
      // three caches the canvas size from creation; follow resizes.
      renderer.setViewport(0, 0, canvas.width, canvas.height)
      renderer.render(scene, camera)
      renderer.resetState()

      // Breathing and fades are time-based, keep frames coming while visible.
      if (document.visibilityState === 'visible') map.triggerRepaint()
    },
  }
}
