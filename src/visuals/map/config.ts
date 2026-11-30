import type { Phase } from '../../core/traffic'

/** CARTO Dark Matter. Free, no key, attribution required (rendered by MapLibre's attribution control). */
export const BASEMAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'

/** Hamburg Rathaus, inside TLD coverage. */
export const INITIAL_VIEW = { longitude: 9.9937, latitude: 53.5503, zoom: 15 }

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

