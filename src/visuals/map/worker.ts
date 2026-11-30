import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

/**
 * MapLibre resolves its worker relative to its own module URL. Vite's dependency
 * pre-bundling moves that module, so point MapLibre at the worker file explicitly.
 * Import this once before the map is created.
 */
setWorkerUrl(workerUrl)
