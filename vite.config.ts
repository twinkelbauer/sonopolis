import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Hamburg Urban Data Platform (SensorThings API) — avoids CORS in dev.
      // fetch('/hh/HH_STA_AutomatisierteVerkehrsmengenerfassung/v1.1/Datastreams')
      '/hh': {
        target: 'https://iot.hamburg.de',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/hh/, ''),
      },
    },
  },
})
