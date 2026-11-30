# Audio harmony: the map picks the mood, the lights play the notes

Status: decided 2026-11-30, ready to build. Scope: `src/audio/`.

## Goal

Whatever is on screen must sound musical, never random. Moving the map should audibly change the harmony, and every traffic light must stay recognizable as "its" sound. The data stays in charge of **when** things sound; the harmony system only decides **which** notes are allowed.

## The final design in five rules

1. **One key per district (Bezirk), D in Hamburg-Mitte** (changed 2026-12-01, see "Key per district" below). No device picks its own root or scale anymore. A shared store `src/audio/harmony.ts` owns the harmony; every pitched device asks it for notes.
2. **North/south sets brightness, west/east sets color.** Two map axes, two musical axes, no quadrants and no special center zone.
3. **The phase sets the register.** Red = bass, amber = mid, green = high.
4. **The pitch pool is filtered by register.** The bass only plays root and fifth, mid plays chord tones, high plays the pentatonic subset of the mode. Clashes are impossible by construction.
5. **Changes land on the grid.** Mode and chord changes wait for the next bar and crossfade; nothing switches mid-note.

## Key per district (added 2026-12-01)

The original single key made moving around the map hard to hear: neighboring modes differ by one note, so the whole city sounded alike. Now the district at the map center (`districtAt` from `src/core/districts.ts`) sets the key root; the north/south mode and west/east color bands still apply on top.

| District | Key |
|---|---|
| Hamburg-Mitte | D |
| Eimsbüttel | G |
| Hamburg-Nord | A |
| Altona | C |
| Wandsbek | E |
| Bergedorf | B |
| Harburg | F |

- Neighbors sit one step apart on the circle of fifths where possible (C-G-D-A-E-B, F next to C), so most border crossings change one or two notes. Mitte borders everyone, so some of its crossings are bigger steps; that is the audible part.
- The root stays within D4 -5..+6 semitones, so registers don't jump.
- A key change follows the same rule as mode changes: held for one bar, lands on the next bar line. Outside Hamburg the last key stays.
- The Overtone Drone got a Harmony select too (follow: snaps to the key root nearest its Pitch knob, glides 2 s on key changes).

## 1. North/south: mode brightness

All modes share the root D. They are ordered from bright to dark, and **neighbors differ by exactly one note**, so walking the map north or south changes one note at a time:

| Band (north → south) | Mode | Changed note | Feel |
|---|---|---|---|
| 1 (northernmost) | D lydian | #4 (G#) | floating, open |
| 2 | D ionian (major) | 4 (G) | plain, home |
| 3 | D mixolydian | b7 (C) | warm, bluesy |
| 4 | D dorian | b3 (F) | cool, urban |
| 5 (southernmost, harbour) | D aeolian | b6 (Bb) | dark, deep |

**Band edges come from the data, not from fixed coordinates.** When the traffic light registry loads (`onSignalsChanged`), sort all signal latitudes and cut them into 5 quantiles. TLD coverage is mostly the inner city; fixed bands would put almost every light into one mode. Quantiles guarantee each mode covers an equal share of real intersections. Fallback before data arrives: equal bands across 53.50..53.62.

## 2. West/east: chord color

Longitude is also cut into data quantiles, 4 bands, and sets how rich the chords are. It never adds notes outside the current mode, it only chooses more of them:

| Band (west → east) | Chord color | Example in D major |
|---|---|---|
| 1 (west, Altona) | triad | D F# A |
| 2 | add9 | D F# A E |
| 3 | 7th | D F# A C# |
| 4 (east, Wandsbek) | sus2/sus4, open fifths | D E A / D G A |

Result: 5 × 4 = 20 distinct but related harmonic zones, and each one is reachable from its neighbors by a small step.

## 3. Within a zone: a slow two-chord vamp, not a progression

Each mode gets **one** vamp: the tonic and the mode's characteristic chord, switching every 4 bars. The characteristic chord contains the note that makes the mode sound like itself, so the mode is audible even through sparse events.

| Mode | Vamp (4 bars each) |
|---|---|
| lydian | I ↔ II (D ↔ E: the G# lives in E) |
| ionian | I ↔ IV |
| mixolydian | I ↔ bVII |
| dorian | i ↔ IV (Dm ↔ G: the B lives in G) |
| aeolian | i ↔ bVI |

When the clock is stopped (rack play/stop), the harmony stays on the tonic.

## 4. Phase → register and pitch pool

| Phase | Register | Allowed notes | Sound | Density control |
|---|---|---|---|---|
| red | octave 2 (73..147 Hz) | **root or fifth** of the current chord | one mono bass voice, saw through a lowpass, slight glide | quantized to the next 8th note, at most 1 note per beat; extra reds raise its filter and velocity instead of adding notes |
| amber, redAmber | octave 3..4 | **chord tones** (3rd, 5th, 7th) | short soft pluck | shares the bell limiter, low velocity |
| green | octave 5..6 | **pentatonic subset of the mode**, chord tones get full velocity, other notes 60% | FM bell (existing `signalBells`) | existing 8 notes / 250 ms cap |

Why these limits:
- **The bass is the safety net.** If the bottom is always root or fifth, the mix never sounds wrong, whatever happens on top.
- **Octave 2, not 1.** The demo will likely run on laptop speakers, which reproduce almost nothing below 80 Hz. A saw at 73 Hz still carries audible harmonics.
- **One bass voice, not one per red light.** 40 visible lights × polyphonic sub bass = mud. Red events drive one voice; more reds make it more intense rather than thicker.
- **Pentatonic on top.** The pentatonic subset has no half steps, so overlapping bell tails never clash. The mode's characteristic note is carried by the vamp chord and the pad, not by random bells.
- **Bells and plucks are not quantized.** The concept requires a light to flash exactly when its note plays, and the drift between intersection cycles is the rhythm. Only the bass snaps to the grid.

## 5. Each light keeps its identity

A light's hashed id (FNV-1a, already in `signalBells.ts`) picks a **slot**, not a note: an index into its pool (chord tone index for amber, pentatonic degree for green) plus an octave offset. When the mode or chord changes, the slot stays and points to the matching note of the new harmony. The same intersection keeps its melodic contour while following the harmony.

## 6. Hysteresis

A band change needs both:
- the viewport center has moved **15% of the band width** past the edge, and
- the new band has been held for **1 bar**.

Then the change is applied on the next bar line: bells and bass switch instantly (they're short), pads and drones crossfade over 2 s. This prevents flickering while the user pans along an edge.

## 7. Store API (`src/audio/harmony.ts`)

```ts
export interface HarmonyState {
  root: number         // key root around D4, set by the district at the map center
  modeIndex: number    // 0..4, lydian..aeolian (north/south band)
  colorIndex: number   // 0..3, triad..sus (west/east band)
  chordIndex: 0 | 1    // vamp position, flips every 4 bars
}
export const harmony: StoreApi<HarmonyState>   // zustand vanilla, like clock.ts
export function scale(): number[]              // current mode intervals
export function pentatonic(): number[]         // consonant subset for the top
export function chordTones(): number[]         // MIDI notes of the current chord incl. color
export function bassNote(useFifth: boolean): number
export function noteFor(id: string, phase: Phase): number   // slot-based, stable per light
export function useHarmony<T>(sel: (s: HarmonyState) => T): T
```

Devices get one select param **Harmony: follow | manual**, defaulting to `follow`. In `manual` their own Root/Scale knobs apply, so jamming still works.

## Build order (one commit each)

Status 2026-11-30 evening: steps 1 to 3 built (Torben). Two deviations:
- **Band edges are fixed constants, not computed from the registry.** The frontend registry only holds lights near the viewport (bbox subscription), so runtime quantiles would always center on the current view. The edges in `harmony.ts` are quantiles of all 8,669 lights that reported a state, fetched once from the backend.
- **A Gate select on bells and bass.** "zoom" (default) plays every visible light from zoom 14; the `MAX_AUDIBLE` cap of 40 kept most live views silent.

1. `feat(audio): add shared harmony store driven by map position`: store, quantile bands from the signal registry, hysteresis, bar-quantized vamp on `onStep`, a `console.info` on every change.
2. `feat(audio): play traffic light phases in harmony registers`: `signalBells` uses `noteFor()` for green and amber; new `signalBass` device for red (mono, quantized).
3. `feat(audio): let pad and sequencer follow the harmony`: `voicing.ts` plays `chordTones()`, `stepSequencer.ts` walks `pentatonic()`.
4. `feat(audio): let ambient devices follow the harmony`: `shruti`, `overtones`, `choir`, `bowls`, `tapeLoops` read root and mode through `devices/scales.ts`.
5. `feat(audio): show current harmony in the rack`: small readout in the tab bar, e.g. `D dorian · add9 · IV`. Optional later: the map shows the band labels (visuals).

Tuning by ear after step 2: band count (5 × 4) and vamp length (4 bars) are the first knobs to adjust.

## Rejected along the way

- **Compass quadrants around the Rathaus.** The densest data sits right at the center, so the four quadrant edges would cross exactly where most lights are. Panning downtown would flip the harmony constantly.
- **A distinct "center" zone.** Same problem, and it adds a sixth mode with no neighbor logic.
- **A 4-chord progression per region.** Too busy for sparse, irregular events; it imposes a song on the data. A modal vamp defines the mode better and reads as ambient.
- **A different root per region.** More dramatic, but crossfades between unrelated keys clash. Same root plus one-note mode steps keeps every transition smooth. *Revisited 2026-12-01: adopted per district with circle-of-fifths neighbors, because the single key made location inaudible.*
- **Fixed lat/lon band edges.** Coverage is concentrated in the inner city, so most bands would be empty.
- **Polyphonic sub bass for every red light.** Mud, and inaudible on laptop speakers.
- **Quantizing all events to the grid.** Breaks the "flash and note at the same moment" rule from the concept and kills the natural drift between intersections.
- **Mapping traffic density to progression speed.** Dropped for now; density already drives volume and filters via the Signal modulator.
