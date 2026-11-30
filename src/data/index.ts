import { startMock } from './mock'
import { startBackendCars } from './sources/backendCars'
import { startBackendTraffic } from './sources/backendTraffic'
import { pollDatastream, type DatastreamSource } from './sources/sensorthings'

/**
 * Register real data sources here. A signal with a real source is no longer mocked.
 * How to find datastream ids: src/data/README.md
 */
const SOURCES: DatastreamSource[] = [
  // { signal: 'traffic', datastreamId: 12345, min: 0, max: 500 },
]

let started = false
export function startData() {
  if (started) return // React StrictMode calls effects twice
  started = true
  startMock(new Set(SOURCES.map((s) => s.signal)))
  SOURCES.forEach(pollDatastream)
  // Traffic lights and car counts from the Go backend (server/). ?source=fake uses the fake feeds in visuals/dev instead.
  if (new URLSearchParams(location.search).get('source') !== 'fake') {
    startBackendTraffic()
    startBackendCars()
  }
}
