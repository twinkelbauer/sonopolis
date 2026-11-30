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
