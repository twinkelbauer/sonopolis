# Go backend (docs/api/openapi.yaml). Static binary on a hardened Chainguard image, runs as non-root.
FROM cgr.dev/chainguard/go:latest AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .

# chainguard/static: no shell, no package manager, ships CA certs (needed for the HTTPS data sources), nonroot user.
FROM cgr.dev/chainguard/static:latest
COPY --from=build /out/server /server
ENV PORT=8080
EXPOSE 8080
ENTRYPOINT ["/server"]
