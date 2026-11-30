import type { Phase } from '../../core/traffic'

/** CARTO Dark Matter. Free, no key, attribution required (rendered by MapLibre's attribution control). */
export const BASEMAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'

/**
 * Wandsbek (Wandsbeker Chaussee): the densest cluster of live TLD signals (~500 reporting lanes at z15).
 * The inner city around the Rathaus looks central but only ~2 lights there actually report.
 */
export const INITIAL_VIEW = { longitude: 10.07, latitude: 53.576, zoom: 15 }

/** On enter the map starts this much zoomed out and eases in to INITIAL_VIEW, in sync with the splash exit. */
export const ENTER_ZOOM_OFFSET = 0.6
export const ENTER_ZOOM_MS = 1800

export const PHASE_COLORS: Record<Phase, string> = {
  green: '#2bff88',
  amber: '#ffb020',
  redAmber: '#ff7a1a',
  red: '#ff3b3b',
  off: '#3a4150',
  unknown: '#5a6170',
}

/** Debounce for viewport reporting while the user pans. */
export const VIEWPORT_DEBOUNCE_MS = 250

