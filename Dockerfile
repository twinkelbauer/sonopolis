# Release image: production Vite build served by nginx (gzip, immutable caching, /api proxy to the Go backend).
# Dev image with hot reload lives in Dockerfile.dev (npm run dev:docker).
# Hardened Chainguard base images (minimal, non-root, rebuilt daily with near-zero CVEs); CI scans them (.github/workflows/security.yml).
FROM cgr.dev/chainguard/node:latest-dev AS build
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
FROM cgr.dev/chainguard/nginx:latest
COPY deploy/nginx.conf /etc/nginx/conf.d/nginx.default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 5173
