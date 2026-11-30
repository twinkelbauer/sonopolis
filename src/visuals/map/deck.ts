import type { Layer } from '@deck.gl/core'
import type { CarCounter } from '../../core/cars'
import type { Phase, TrafficSignal } from '../../core/traffic'
import { PHASE_COLORS } from './config'

/** Everything a deck layer factory needs to build one frame. */
export interface FrameContext {
  now: number
  zoom: number
  signals: TrafficSignal[]
  /** Car counting stations (empty when hidden via the debug panel) */
  cars: CarCounter[]
  /** 0..1 pulse for a signal id, 1 right after its phase changed */
  pulse: (id: string) => number
  /** Changes whenever colors may have changed (use in updateTriggers) */
  phaseVersion: number
  /** Changes on every rebuilt frame (use in updateTriggers for animated accessors) */
  frame: number
  /** Global size multiplier from the debug panel */
  glowScale: number
}

/** A map layer = a function returning deck.gl layers for the current frame. */
export type DeckLayerFactory = (ctx: FrameContext) => Layer | Layer[] | null

type RGB = [number, number, number]
const hexToRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const PHASE_RGB = Object.fromEntries(Object.entries(PHASE_COLORS).map(([k, v]) => [k, hexToRgb(v)])) as Record<Phase, RGB>

export const phaseRgb = (phase: Phase): RGB => PHASE_RGB[phase] ?? PHASE_RGB.unknown

/** Additive blending: overlapping glows add up to light, like real lamps. */
export const ADDITIVE = {
  blend: true,
  blendColorOperation: 'add',
  blendColorSrcFactor: 'src-alpha',
  blendColorDstFactor: 'one',
  blendAlphaOperation: 'add',
  blendAlphaSrcFactor: 'one',
  blendAlphaDstFactor: 'one-minus-src-alpha',
  depthWriteEnabled: false,
} as const
