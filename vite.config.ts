import { defineConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'

// Go backend (server/) behind the same origin, so the browser never needs port 8080.
// In docker compose dev BACKEND_URL=http://server:8080; locally it defaults to localhost.
// The release image (Dockerfile) does the same with nginx (deploy/nginx.conf).
const proxy: Record<string, ProxyOptions> = {
  '/api': {
    target: process.env.BACKEND_URL ?? 'http://localhost:8080',
    ws: true,
    rewrite: (path) => path.replace(/^\/api/, ''),
  },
}

// Big vendor libs in their own long-cacheable chunks, downloaded in parallel.
const VENDOR_CHUNKS: Record<string, string[]> = {
  maplibre: ['maplibre-gl', 'react-map-gl'],
  deck: ['@deck.gl', '@luma.gl', '@loaders.gl', '@math.gl', '@probe.gl'],
  three: ['three'],
  tone: ['tone', 'standardized-audio-context'],
  faust: ['@grame/faustwasm'],
  react: ['react', 'react-dom', 'scheduler', 'zustand'],
  leva: ['leva', '@radix-ui', '@stitches', '@use-gesture'],
}

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          for (const [chunk, pkgs] of Object.entries(VENDOR_CHUNKS)) {
            if (pkgs.some((p) => id.includes(`/node_modules/${p}/`))) return chunk
          }
          return 'vendor'
        },
      },
    },
  },
})
