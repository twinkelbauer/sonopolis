/**
 * WebSocket URL of the Go backend (server/). Same origin by default: Vite proxies /api to the backend
 * (vite.config.ts), so this works locally, in docker compose and on the deployment without exposing port 8080.
 * Override with VITE_BACKEND_WS (full ws:// or wss:// URL).
 */
export const BACKEND_WS_URL: string =
  import.meta.env.VITE_BACKEND_WS ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`
