# Docs

Project documentation. Planning notes, ideas, and task breakdowns live in [`planning/`](planning/).

- [frontend-effects.md](frontend-effects.md): three.js / WebGL shader effects for the UI (splash screen, overlays).

## Working in isolation

Switch off other teams' parts while you work on yours. Features: `map`, `data`, `debug`, `rack`.

- Whole dev server: `npm run dev -- --no-map --no-data` (the `--` is required by npm)
- One browser tab: add URL params, e.g. `http://localhost:5173/?nomap&nodata`
