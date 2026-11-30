# Go backend (docs/api/openapi.yaml). Static binary on a hardened Chainguard image, runs as non-root.
FROM cgr.dev/chainguard/go:latest AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .
# Empty cache dir owned by the nonroot user; a fresh named volume mounted on /data inherits this ownership.
RUN mkdir -p /out/data

# chainguard/static: no shell, no package manager, ships CA certs (needed for the HTTPS data sources), nonroot user.
FROM cgr.dev/chainguard/static:latest
COPY --from=build /out/server /server
COPY --from=build --chown=65532:65532 /out/data /data
ENV PORT=8080
# Traffic-light geometry cache (lightcache.go); mount a volume here so it survives redeploys.
ENV CACHE_DIR=/data
EXPOSE 8080
ENTRYPOINT ["/server"]
