# Release image: production Vite build served by nginx (gzip, immutable caching, /api proxy to the Go backend).
# Dev image with hot reload lives in Dockerfile.dev (npm run dev:docker).
# Hardened Chainguard base images (minimal, non-root, near-zero CVEs), pinned by digest so a commit always builds
# the same image. Chainguard's free tier only has latest/latest-dev tags, so the tag is a label and the digest pins.
# Refresh: Dependabot (docker ecosystem) or `node scripts/image-pins.mjs update`; CI scans the result (security.yml).
# node 26.13.1, image built 2026-11-29
FROM cgr.dev/chainguard/node:latest-dev@sha256:c29ceec5977bc1a11e164ce1799c7295d77055591b136c77ae22eacb840d8825 AS build
WORKDIR /app
ENV SKIP_ENSURE_DEPS=1
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
# .git is in the build context (only this stage, not the final image) so vite can stamp commit + deploy tag
# into the debug panel. If the deployer builds without .git, pass --build-arg GIT_SHA=... --build-arg GIT_TAG=...
ARG GIT_SHA GIT_TAG GIT_BRANCH
COPY --chown=node:node . .
RUN npm run build

# Shell-less nginx, runs as non-root (uid 65532). Listens on 5173 like the dev container, so the deployment proxy needs no change.
# image built 2026-11-28
FROM cgr.dev/chainguard/nginx:latest@sha256:d239032a6d1b60f24b60dc3366fcd4130e27b1a8f6c0c112c234b88db09755b9
COPY deploy/nginx.conf /etc/nginx/conf.d/nginx.default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 5173
