# Dev image for the Vite dev server. Runs entirely as the unprivileged `node` user.
FROM node:22-alpine

WORKDIR /app
# Deps come from `npm ci` below; skip scripts/ensure-deps.mjs on `npm run dev`.
ENV SKIP_ENSURE_DEPS=1
RUN chown node:node /app
USER node

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

COPY --chown=node:node . .

EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]
