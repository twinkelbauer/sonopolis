# Go backend (docs/api/openapi.yaml). Static binary on a hardened Chainguard image, runs as non-root.
# Base images pinned by digest (refresh: Dependabot or `node scripts/image-pins.mjs update`, see ../CLAUDE.md).
# go 1.27.4, image built 2026-11-29
FROM cgr.dev/chainguard/go:latest@sha256:21829afc023818562ed6eb50ece3f6f0e38f81a2a80bd6bd8c229251af6fb93d AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .
# Empty cache dir owned by the nonroot user; a fresh named volume mounted on /data inherits this ownership.
RUN mkdir -p /out/data

# chainguard/static: no shell, no package manager, ships CA certs (needed for the HTTPS data sources), nonroot user.
# image built 2026-11-23
FROM cgr.dev/chainguard/static:latest@sha256:599c3cd7597b84aa149c4282beecc8c6d4e1cb5c95dc8d982e70cd0a2a9147a2
COPY --from=build /out/server /server
COPY --from=build --chown=65532:65532 /out/data /data
ENV PORT=8080
# Traffic-light geometry cache (lightcache.go); mount a volume here so it survives redeploys.
ENV CACHE_DIR=/data
EXPOSE 8080
ENTRYPOINT ["/server"]
