# data/ — Hamburg open data → signals

**Writes:** `setSignal()` · **Entry:** `index.ts` → `startData()`

Every signal is mocked (random walk, `mock.ts`) until a real source exists for it.

## Adding a real source
1. Find a datastream in Hamburg's SensorThings API (CORS is open, so you can call it directly from the browser):
   - Search by name: `https://iot.hamburg.de/v1.1/Datastreams?$select=@iot.id,name&$filter=substringof('Fahrrad',name)`
   - Latest value: `https://iot.hamburg.de/v1.1/Datastreams(<id>)/Observations?$top=1&$orderby=phenomenonTime desc`
   - Skip streams whose name says "veraltet" (outdated), and check that the latest `phenomenonTime` is recent.
2. Add `{ signal, datastreamId, min, max }` to `SOURCES` in `index.ts`. `min` and `max` map the raw value to 0..1.
3. For other APIs (Transparenzportal/CKAN, HVV, weather…), add a file in `sources/` that calls `setSignal`.

Ideas: bike counters, traffic counts, Elbe water level at St. Pauli, air quality, parking, EV chargers.

## Traffic lights (live, from our backend)
`sources/backendTraffic.ts` feeds `core/traffic.ts` from the Go backend's WebSocket (`server/`, protocol in `docs/api/openapi.yaml` → `/ws`).
- Run the backend: `cd server && go run .` (port 8080), then open the app (live is the default; `?source=fake` switches to the fake feed in `visuals/dev/`).
- Subscribes to the map viewport (+25% padding), resubscribes on pan/zoom, reconnects on drop.
- Raw TLD states are decoded to `Phase` here (`decodePhase`); flashing amber/green map to amber/green.

## Car counts (live, from our backend)
`sources/backendCars.ts` feeds `core/cars.ts` from the same WebSocket (label `cars`, no bbox since there are only ~830 stations). Values are vehicles per 5 min; the upstream feed can be hours stale.
