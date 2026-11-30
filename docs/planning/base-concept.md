# Sound of the City: Hamburg Traffic Light Synth

Project brief and build prompt. It serves two purposes: aligning the team on what we are building, and being handed to a coding assistant as the starting prompt.

## The idea in one sentence

A website where you move across a dark top-down map of Hamburg, watch real traffic lights change in real time, and hear a synthesizer played by exactly the traffic lights currently visible on screen.

## Core experience

1. The user opens the site and sees a dark map of Hamburg with a start button. (Browsers block audio until the user interacts, so the button is required.)
2. After pressing start, traffic lights in the visible map section appear as glowing points or lines in their current signal color.
3. Whenever a visible light changes phase, it flashes on the map and triggers a sound at the same moment.
4. Panning or zooming changes which lights are visible, and therefore changes the music. Every neighborhood and every intersection sounds different.

The map viewport is the instrument: what you see is what you hear, and nothing else plays.

## What makes it worth building

- The map explains the sound. A point pulses exactly when its note plays, so anyone understands the link within seconds.
- The data is real and live. Replacing it with random numbers must sound noticeably different; if it does not, the sound mapping is wrong.
- Intersections run on slightly different cycle lengths, so their patterns drift against each other. That gives musical structure for free.

## Data source

Traffic Lights Data Hamburg (TLD), part of the city's Urban Data Platform.

- HTTP: `https://tld.iot.hamburg.de/v1.1` (OGC SensorThings API)
- Real time: MQTT over WebSocket, one topic per datastream: `v1.1/Datastreams(<id>)/Observations`
- Entities: Things (signals/lanes with a geometry) → Datastreams (signal state, cycle second, program, detectors) → Observations (the events)
- Spatial filter example:
  `/Things?$filter=st_intersects(Locations/location,geography'POLYGON((lon lat, ...))')&$expand=Datastreams`
- Coverage is partial (roughly the inner city), and the system has a history of dropped messages.

To verify in the first hour, before building on it:

- [ ] HTTP endpoint responds and allows cross-origin requests from a browser
- [ ] Exact WebSocket URL for MQTT, and that it is reachable from the venue network
- [ ] Datastream type field and its values (expected: `properties/layerName`, e.g. `primary_signal`)
- [ ] Encoding of signal states in observation results (which value means red, amber, green)
- [ ] Geometry type of Things (points or lane lines)

## Tech stack

Single-page app, no backend.

- MapLibre GL JS for the map, with a dark basemap (e.g. CARTO Dark Matter, attribution required)
- mqtt.js for live data over WebSocket
- Tone.js for sound

## How it works

1. On load, fetch all Things with geometry and datastreams for the covered area once, following `@iot.nextLink` pagination. Keep them in memory as GeoJSON.
2. Render them as a map layer, colored by the last known signal state.
3. On every map `moveend`, compute which signals lie inside the current viewport.
4. Diff against the current MQTT subscriptions: subscribe to signals that entered the view, unsubscribe from those that left.
5. On each incoming observation: update the feature's color, trigger a short pulse animation, and trigger the sound for that signal.

### Viewport rules

- Hard cap on audible signals (start with about 40). Above the cap, show a hint to zoom in instead of playing noise.
- Below a minimum zoom level, no sound; the map shows where data exists so the user knows where to go.
- Debounce subscription changes while the user is still panning.

## Sound mapping (first proposal, expect to iterate)

- Phase change to green: note on. Change to red: softer, lower note or note off.
- Pitch: fixed per signal, taken from one shared scale (pentatonic to start) so everything stays consonant. Derived from the signal's ID so it is stable across sessions.
- Stereo pan: horizontal screen position of the signal. Left on the map sounds left.
- Volume: distance from the center of the viewport, so the middle of the screen is the focus.
- Later, if time allows: detector events (car, bike, pedestrian) as percussion; signal program changes (day/night) as a change of timbre.

The mapping is the actual product. It gets tuned by ear, early and often.

## Scope

Must have for the demo:

- Dark map, visible signals, live color changes
- Sound triggered by phase changes of visible signals only
- Start button, voice cap, zoom hint
- Recorded fallback: log all incoming MQTT messages with timestamps from day one, and add a replay mode that feeds the log into the same pipeline

Nice to have:

- Detector events as a second sound layer
- A few preset locations ("jump to a green-wave corridor")
- Simple controls: scale, tempo feel, mute layers

Not in scope:

- Backend, accounts, persistence
- Whole-city playback at once
- Traffic data from a second source
- Map styling beyond the basics

## Milestones

1. Data check: all verification boxes above ticked, one signal's phase changes logged to the console.
2. First sound: one intersection, hard-coded, plays notes on phase changes.
3. Map: signals rendered and recolored live.
4. Viewport logic: subscriptions follow the map, cap and zoom hint work.
5. Tuning: sound mapping iterated by ear; replay fallback tested.
6. Demo prep: two or three good-sounding locations picked and rehearsed.

## Open decisions for the team

- Who is this for: art piece, public installation, or a tool with a practical use? This shapes the pitch.
- Which demo locations? A single corridor with a green wave will sound more structured than a random area.
- One synth voice for everything, or different timbres per signal type (cars, bikes, pedestrians)?
- Should the user be able to change the sound, or is it a fixed composition?

## Instructions for the coding assistant

Build the app described above as a single-page site. Start with milestone 1 and 2 before touching the map. Do not assume field names or state encodings in the TLD API: inspect live responses first and adapt. Keep data handling, map rendering and sound in separate modules connected by a single event stream, so the replay fallback can substitute for the live MQTT feed without other changes. Prefer a working, plain result over polish.
