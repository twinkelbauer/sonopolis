# server/ — Go backend

Implements [`docs/api/openapi.yaml`](../docs/api/openapi.yaml) (in-memory, CORS open) and fills it with live Hamburg traffic data.

```
cd server && go run .          # listens on :8080 (override with PORT=...)
docker compose up --build server   # same, in a container (also started by plain `docker compose up`)
curl 'localhost:8080/points?label=traffic%20lights&bbox=9.98,53.54,10.01,53.56&limit=1000'
```

## Startup cache

With `CACHE_DIR` set, traffic-light geometry is saved to `$CACHE_DIR/traffic-lights.json` after every complete upstream load and restored at startup, so lights are served right away instead of after the ~20k-light fetch ([`lightcache.go`](lightcache.go)). The image sets `CACHE_DIR=/data`, and `compose.yaml` mounts the `server-cache` volume there. Unset (plain `go run .`) = no cache.

## Adding a source

Add an entry to `sources` in [`sources.go`](sources.go); every entry starts automatically with the server. `Load` runs at startup and every `Every`; `Stream` (optional) starts a live feed (e.g. MQTT). Write points with `store.Upsert` / `store.SetValue`, using your own `label` and id prefix. For SensorThings APIs reuse `fetchAll` and `Location.centroid()` from `sensorthings.go`.

## Live updates: `GET /ws`

WebSocket, protocol in the spec under `/ws`. Short version:

```js
const ws = new WebSocket('ws://localhost:8080/ws')
ws.onopen = () => ws.send(JSON.stringify({ type: 'subscribe', labels: ['traffic lights'], bbox: [minLon, minLat, maxLon, maxLat], excludeValues: [9] }))
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.type === 'snapshot') { /* m.points: all matching points */ }
  if (m.type === 'update')   { /* m.point (new value), m.prev (old value) → one phase change */ }
}
// on map moveend: send another subscribe with the new bbox → fresh snapshot
```

Measured 2026-11-30 evening: inner-city viewport ≈ 1.5k lights, ~3 phase changes/s; whole city ≈ 20k points, ~165 updates/s.

## Labels

| label | source | one point per | `value` | `updatedAt` |
| --- | --- | --- | --- | --- |
| `traffic lights` | TLD MQTT firehose `tcp://tld.iot.hamburg.de:1883`, geometry from `https://tld.iot.hamburg.de/v1.1` | `primary_signal` datastream (~20k lane connections), id `tl_<datastreamId>`, at the lane's centroid, `kind` from the Thing's `laneType` (Fußgänger → pedestrian, KFZ/Bus → car, Radfahrer → bike), `intersection` (`trafficLightsID`) and `group` (`<intersection>:<signalGroupID>`; lanes of one group switch together) | signal state: 0 dark, 1 red, 2 amber, 3 green, 4 red-amber, 5 amber-flashing, 6 green-flashing, 9 unknown | time of last phase change |
| `cars` | `https://iot.hamburg.de/v1.1`, `Anzahl_Kfz_Zaehlstelle_5-Min`, polled every 5 min | counting station (~830), id `car_<datastreamId>` | vehicles in the latest 5-min interval | end of that interval |

Points created through `POST /points` get ids `p_<hex>` and live next to the ingested ones (lost on restart).

## Data facts (checked 2026-11-30)

- Traffic lights: ~700 MQTT msgs/s on the firehose. Lights start as `9` and get a state on their first phase change; only part of the ~20k lanes are active at any time (partial coverage), the rest stay `9`.
- TLD keeps only a **~7-day rolling history** over HTTP (`/Datastreams(<id>)/Observations`). Anything older must be recorded ourselves.
- Car counts: history back to **2020** (pre-2026-03 streams are named "... (veraltet)"). New 5-min counts normally arrive ~2-3 min after the interval ends (also 15-min/1h/day/week aggregates exist). The feed has outages: on 2026-11-30 the last count was from 2026-11-29 09:25 UTC (~33 h gap), so check `updatedAt`.

## Telemetry: `GET /health`

`telemetry.go` samples memory (container cgroup limit → host RAM → Go runtime fallback), 1-min load and goroutines every 15 s. On trouble (mem ≥ 85 %, load ≥ 2× CPUs, goroutine leak) it logs `TELEMETRY WARN ...` every sample and `/health` returns **503**; otherwise 200 plus a `TELEMETRY ok` summary line every 10 min. Thresholds are constants at the top of the file. Through nginx: `curl https://<host>/api/health`, logs: `docker compose logs server | grep TELEMETRY`.
