# Release image: production Vite build served by nginx (gzip, immutable caching, /api proxy to the Go backend).
# Dev image with hot reload lives in Dockerfile.dev (npm run dev:docker).
FROM node:22-alpine AS build
WORKDIR /app
ENV SKIP_ENSURE_DEPS=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Unprivileged nginx: runs as non-root and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
