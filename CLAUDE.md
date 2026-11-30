# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Context

Sonopolis is a hackathon project built by a team of 4 people working in parallel. Speed beats ceremony. Stack: Vite 5 + React 18 + TypeScript, MapLibre GL 5 (via react-map-gl) + deck.gl 9 for the map, zustand, Tone.js for audio, leva for debug controls.

Commands: `npm run dev`, `npm run typecheck` (run before every push), `npm run build`.

Don't start the dev server (`npm run dev`) yourself. The human in the loop already has one running, so use that instance when you need to check a change.

## No tests

Do not write tests (unit, integration, e2e) or add test frameworks. Speed is the priority. Verify changes by running the app instead.

## Repository layout

- `src/core/`: shared signal bus contract. All signals are numbers 0..1. Teams communicate only through it.
- `src/data/`, `src/audio/`, `src/visuals/`, `src/ui/`: one area per teammate. Stay inside the area you're working on. Each has a README with its entry point and extension pattern.
- Add new voices or layers via the folder's own `index` file, not `App.tsx`.
- `server/`: Go backend implementing `docs/api/openapi.yaml` (`cd server && go run .`, port 8080). Keep it in sync with the spec.
- `docs/`: project documentation.
- `docs/planning/`: hackathon planning (ideas, scope, task splits, decisions). Check here first for what is being built and who owns what; record new decisions here.

## Git workflow (trunk-based, always on `main`)

This overrides the default "commit/push only when asked" behavior: the team has durably authorized committing and pushing.

- Work directly on `main`. No feature branches, no pull requests.
- Commit small, self-contained changes often and push immediately after each commit.
- Use [Conventional Commits](https://www.conventionalcommits.org/): `<type>(<optional scope>): <description>`, e.g. `feat(audio): add playback controls`. Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `build`, `ci`, `chore`. Imperative mood, lowercase, no trailing period.
- Before pushing, always sync: `git pull --rebase origin main`, then `git push origin main`.
- If the push is rejected because someone else pushed first, pull with rebase again and retry.
- Resolve conflicts automatically without asking:
  - Read both sides and merge them so that both teammates' changes survive. Never blindly take `--ours`/`--theirs` or drop someone else's work.
  - For generated files (lockfiles, build output), regenerate them instead of hand-merging.
  - After resolving, `git add` the files and `git rebase --continue`, then push.
  - Only stop and ask if the two changes are semantically incompatible (e.g. both rewrote the same function to do different things).
- Never force-push to `main` and never rewrite already-pushed history.

## Deploying

When someone asks to deploy, create a new annotated git tag on the current `main` and push it. Name the tag after a real, rare animal, lowercase and kebab-case (e.g. `vaquita`, `kakapo`, `saola`, `amur-leopard`). Check `git tag` first so you never reuse a name.

```sh
git pull --rebase origin main
git tag -a <animal-name> --no-sign -m "deploy: <animal-name>"
git push origin <animal-name>
```

Always create deploy tags with `--no-sign` and push them right away, without asking. GPG signing needs an interactive passphrase prompt that agents can't answer.

- Do not commit secrets, `.env` files, or IDE folders (`.idea/`).

## Container images and CI actions: pin by digest, never floating tags

- Every `FROM` in a Dockerfile, every compose `image:` that is pulled rather than built, and every `uses:` in a workflow is pinned: `image:tag@sha256:<digest>` / `owner/action@<40-char commit sha>` with a `# vX.Y.Z` comment. Plain `:latest`, `:24` or `@v4` are not allowed.
- Chainguard's free tier only serves `latest`/`latest-dev` tags, so the tag stays as a readable label and the digest does the pinning. Pin the multi-arch index digest (what the registry returns for the tag), not a per-arch manifest.
- `npm run check:images` (`scripts/image-pins.mjs`) enforces this; it runs as a pre-commit hook and as the `pins` job in `.github/workflows/security.yml`.
- Refresh pins with Dependabot (docker ecosystem) or `node scripts/image-pins.mjs update`, then rebuild and commit. When the daily Grype job fails on a fixable CVE in a base image, that is the cue.
