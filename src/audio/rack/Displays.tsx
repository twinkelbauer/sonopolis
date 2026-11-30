import { useEffect, useRef } from 'react'
import * as Tone from 'tone'
import type { DisplaySpec, ParamValue } from '../devices/types'

/** Analysers tapped off a device's rack channel. */
export interface Taps {
  wave: Tone.Analyser
  fft: Tone.Analyser
}

export function createTaps(): Taps {
  // 512 bins is enough for a 128 px spectrum and halves the FFT work per frame.
  return { wave: new Tone.Analyser('waveform', 1024), fft: new Tone.Analyser({ type: 'fft', size: 512, smoothing: 0.75 }) }
}

const W = 128
const H = 60
const AMBER = '#ffb21d'
const DIM = '#ffb21d40'
const GRID = '#2c3039'
const TEXT = '#8a909c'

type Values = Record<string, ParamValue>
type Ctx = CanvasRenderingContext2D
type Panel = { kind: 'scope' } | { kind: 'spectrum' } | DisplaySpecWithKind
type DisplaySpecWithKind = DisplaySpec & { kind: 'spec' }

/** LFO shapes matching the Web Audio oscillator waveforms. p = phase in cycles. */
function lfoShape(wave: string, p: number) {
  const f = p - Math.floor(p)
  switch (wave) {
    case 'triangle':
      return f < 0.25 ? 4 * f : f < 0.75 ? 2 - 4 * f : 4 * f - 4
    case 'sawtooth':
      return 2 * ((f + 0.5) % 1) - 1
    case 'square':
      return f < 0.5 ? 1 : -1
    default:
      return Math.sin(2 * Math.PI * f)
  }
}

function label(ctx: Ctx, text: string, right?: string) {
  ctx.font = '9px system-ui, sans-serif'
  ctx.fillStyle = TEXT
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  ctx.fillText(text, 4, 3)
  if (right) {
    ctx.textAlign = 'right'
    ctx.fillText(right, W - 4, 3)
  }
}

function midline(ctx: Ctx) {
  ctx.strokeStyle = GRID
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, H / 2)
  ctx.lineTo(W, H / 2)
  ctx.stroke()
}

/** Scrolling trace: the "now" point sits at 75 % width, two cycles fit the window. */
function drawLfo(ctx: Ctx, s: Extract<DisplaySpec, { type: 'lfo' }>, v: Values, phase: number) {
  const depth = v[s.depth] as number
  const wave = v[s.wave] as string
  const amp = (H / 2 - 10) * depth
  const nowX = W * 0.75
  const cycles = 2
  midline(ctx)
  ctx.setLineDash([2, 3])
  ctx.strokeStyle = GRID
  ctx.strokeRect(0.5, 10.5, W - 1, H - 21)
  ctx.setLineDash([])

  const y = (x: number) => H / 2 - lfoShape(wave, phase + ((x - nowX) / W) * cycles) * amp
  const trace = (x0: number, x1: number, color: string, width: number) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    for (let x = x0; x <= x1; x++) x === x0 ? ctx.moveTo(x, y(x)) : ctx.lineTo(x, y(x))
    ctx.stroke()
  }
  trace(0, nowX, AMBER, 1.5)
  trace(nowX, W, DIM, 1.5)

  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(nowX, y(nowX), 2.5, 0, Math.PI * 2)
  ctx.fill()
  label(ctx, 'LFO', s.target ? `→ ${v[s.target]}` : undefined)
}

// Filter response is computed by a real BiquadFilterNode, so Q behaves exactly like the audio path.
const RESP_N = W
let respCtx: OfflineAudioContext | null = null
let biquad: BiquadFilterNode | null = null
const respFreqs = new Float32Array(RESP_N)
const respMag = new Float32Array(RESP_N)
const respPhase = new Float32Array(RESP_N)
const F_MIN = 20
const F_MAX = 20000
for (let i = 0; i < RESP_N; i++) respFreqs[i] = F_MIN * (F_MAX / F_MIN) ** (i / (RESP_N - 1))

function response(type: BiquadFilterType, freq: number, q: number) {
  if (!biquad) {
    respCtx = new OfflineAudioContext(1, 1, 48000)
    biquad = respCtx.createBiquadFilter()
  }
  biquad.type = type
  biquad.frequency.value = Math.min(freq, 23000)
  biquad.Q.value = q
  biquad.getFrequencyResponse(respFreqs, respMag, respPhase)
  return respMag
}

const DB_TOP = 24
const DB_BOTTOM = -36
const dbY = (db: number) => 10 + ((DB_TOP - Math.max(DB_BOTTOM, Math.min(DB_TOP, db))) / (DB_TOP - DB_BOTTOM)) * (H - 12)
const freqX = (f: number) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * W

function freqGrid(ctx: Ctx) {
  ctx.strokeStyle = GRID
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const f of [100, 1000, 10000]) {
    const x = Math.round(freqX(f)) + 0.5
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
  }
  ctx.stroke()
}

function curve(ctx: Ctx, mag: Float32Array, color: string, fill?: string) {
  ctx.beginPath()
  for (let i = 0; i < RESP_N; i++) {
    const x = (i / (RESP_N - 1)) * W
    const yy = dbY(20 * Math.log10(mag[i] || 1e-6))
    i === 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy)
  }
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.stroke()
  if (fill) {
    ctx.lineTo(W, H)
    ctx.lineTo(0, H)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
  }
}

function drawFilter(ctx: Ctx, s: Extract<DisplaySpec, { type: 'filter' }>, v: Values, lfo: number) {
  const type = ((s.typeKey && (v[s.typeKey] as BiquadFilterType)) || s.filterType) ?? 'lowpass'
  const base = v[s.cutoff] as number
  const q = v[s.reso] as number
  freqGrid(ctx)
  ctx.strokeStyle = GRID
  ctx.beginPath()
  ctx.moveTo(0, dbY(0) + 0.5)
  ctx.lineTo(W, dbY(0) + 0.5)
  ctx.stroke()

  const modActive = s.mod && (!s.mod.when || v[s.mod.when.key] === s.mod.when.equals)
  let cutoff = base
  if (modActive) {
    curve(ctx, response(type, base, q), DIM)
    cutoff = base * 2 ** (lfo * (v[s.mod!.depth] as number) * s.mod!.octaves)
  }
  curve(ctx, response(type, cutoff, q), AMBER, '#ffb21d22')

  const x = freqX(Math.min(F_MAX, Math.max(F_MIN, cutoff)))
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(x, dbY(20 * Math.log10(response(type, cutoff, q)[Math.round((x / W) * (RESP_N - 1))] || 1e-6)), 2.5, 0, Math.PI * 2)
  ctx.fill()
  label(ctx, 'Filter', cutoff >= 1000 ? `${(cutoff / 1000).toFixed(1)}k` : `${cutoff.toFixed(0)} Hz`)
}

/** Oscilloscope with rising zero-crossing trigger and smoothed auto-gain. */
function drawScope(ctx: Ctx, taps: Taps, gain: { v: number }) {
  const buf = taps.wave.getValue() as Float32Array
  let start = 0
  for (let i = 1; i < buf.length / 2; i++) {
    if (buf[i - 1] <= 0 && buf[i] > 0) {
      start = i
      break
    }
  }
  const len = buf.length / 2
  let peak = 0
  for (let i = start; i < start + len; i++) peak = Math.max(peak, Math.abs(buf[i]))
  gain.v += (Math.max(peak, 0.02) - gain.v) * 0.1
  const amp = (H / 2 - 6) / gain.v

  midline(ctx)
  ctx.strokeStyle = AMBER
  ctx.lineWidth = 1.5
  ctx.beginPath()
  for (let i = 0; i < len; i++) {
    const x = (i / (len - 1)) * W
    const y = H / 2 - buf[start + i] * amp
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
  }
  ctx.stroke()
  const db = 20 * Math.log10(peak || 1e-6)
  label(ctx, 'Scope', peak > 1e-4 ? `${db.toFixed(0)} dB` : '–')
}

/** Log-frequency spectrum, max of bins per pixel column. */
function drawSpectrum(ctx: Ctx, taps: Taps) {
  const bins = taps.fft.getValue() as Float32Array
  const nyq = Tone.getContext().sampleRate / 2
  const top = -10
  const bottom = -100
  freqGrid(ctx)
  ctx.beginPath()
  for (let x = 0; x <= W; x++) {
    const f0 = F_MIN * (F_MAX / F_MIN) ** (x / W)
    const f1 = F_MIN * (F_MAX / F_MIN) ** ((x + 1) / W)
    const b0 = Math.floor((f0 / nyq) * bins.length)
    const b1 = Math.max(b0 + 1, Math.floor((f1 / nyq) * bins.length))
    let db = -Infinity
    for (let b = b0; b < b1 && b < bins.length; b++) db = Math.max(db, bins[b])
    const t = (Math.max(bottom, Math.min(top, db)) - bottom) / (top - bottom)
    const y = H - t * (H - 12)
    x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
  }
  ctx.strokeStyle = AMBER
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineTo(W, H)
  ctx.lineTo(0, H)
  ctx.closePath()
  ctx.fillStyle = '#ffb21d26'
  ctx.fill()
  label(ctx, 'Spectrum')
}

/** Scrolling history of a modulator value, newest on the right. */
function drawSignal(ctx: Ctx, hist: number[]) {
  const top = 12
  const y = (v: number) => H - 2 - v * (H - top - 2)
  ctx.strokeStyle = GRID
  ctx.setLineDash([2, 3])
  ctx.strokeRect(0.5, top + 0.5, W - 1, H - top - 2)
  ctx.setLineDash([])
  if (!hist.length) return
  ctx.beginPath()
  hist.forEach((v, i) => {
    const x = W - hist.length + i
    i === 0 ? ctx.moveTo(x, y(v)) : ctx.lineTo(x, y(v))
  })
  ctx.strokeStyle = AMBER
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineTo(W, H)
  ctx.lineTo(W - hist.length, H)
  ctx.closePath()
  ctx.fillStyle = '#ffb21d22'
  ctx.fill()
  const last = hist[hist.length - 1]
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(W - 1.5, y(last), 2.5, 0, Math.PI * 2)
  ctx.fill()
  label(ctx, 'Signal', `${Math.round(last * 100)} %`)
}

/**
 * Row of live canvases for one rack device: the device's declared displays plus scope and spectrum.
 * One rAF loop drives them all so the LFO and filter displays share the same phase clock.
 */
export function Displays(props: {
  specs?: DisplaySpec[]
  values: Values
  taps: Taps
  /** false for devices without sound (modulators): no scope and spectrum */
  audio?: boolean
  /** Source for the 'signal' display. */
  modValue?: () => number
}) {
  const { specs = [], values, taps, audio = true } = props
  const panels: Panel[] = [
    ...specs.map((s) => ({ ...s, kind: 'spec' as const })),
    ...(audio ? [{ kind: 'scope' as const }, { kind: 'spectrum' as const }] : []),
  ]
  const modValueRef = useRef(props.modValue)
  modValueRef.current = props.modValue
  const canvases = useRef<(HTMLCanvasElement | null)[]>([])
  const valuesRef = useRef(values)
  valuesRef.current = values
  const panelsRef = useRef(panels)
  panelsRef.current = panels
  const root = useRef<HTMLDivElement>(null)
  const visible = useRef(true)

  useEffect(() => {
    const dpr = window.devicePixelRatio || 1
    let raf = 0
    let last = performance.now()
    let phase = 0
    const gain = { v: 0.1 }
    const hist: number[] = []
    let sampleT = 0
    let frameNo = 0

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      // 30 Hz is plenty for 128 px canvases; skip hidden tabs and cards scrolled out of the rack,
      // so the map and Tone's scheduler get the main thread back.
      if (++frameNo % 2 || document.hidden || !visible.current) return
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const v = valuesRef.current
      const lfoSpec = panelsRef.current.find((p): p is DisplaySpecWithKind & { type: 'lfo' } => p.kind === 'spec' && p.type === 'lfo')
      if (lfoSpec) phase += (v[lfoSpec.rate] as number) * dt
      const lfo = lfoSpec ? lfoShape(v[lfoSpec.wave] as string, phase) : 0
      // ~15 samples/s: the 128 px window shows the last ~8 s
      sampleT += dt
      if (modValueRef.current && sampleT >= 1 / 15) {
        sampleT = 0
        hist.push(modValueRef.current())
        if (hist.length > W) hist.shift()
      }

      panelsRef.current.forEach((p, i) => {
        const c = canvases.current[i]
        const ctx = c?.getContext('2d')
        if (!c || !ctx) return
        if (c.width !== W * dpr) {
          c.width = W * dpr
          c.height = H * dpr
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, W, H)
        if (p.kind === 'scope') drawScope(ctx, taps, gain)
        else if (p.kind === 'spectrum') drawSpectrum(ctx, taps)
        else if (p.type === 'lfo') drawLfo(ctx, p, v, phase)
        else if (p.type === 'filter') drawFilter(ctx, p, v, lfo)
        else if (p.type === 'signal') drawSignal(ctx, hist)
      })
    }
    raf = requestAnimationFrame(frame)
    const io = new IntersectionObserver(([e]) => {
      visible.current = e.isIntersecting
    })
    if (root.current) io.observe(root.current)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [taps])

  return (
    <div ref={root} className="device-displays">
      {panels.map((_, i) => (
        <canvas key={i} ref={(el) => {
            canvases.current[i] = el
          }} className="display" style={{ width: W, height: H }} />
      ))}
    </div>
  )
}
