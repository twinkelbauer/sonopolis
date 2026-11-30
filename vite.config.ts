import { defineConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'

// Build info for the debug panel (src/ui/DebugInfo.tsx). Env vars win (CI/docker build args),
// then the git CLI, then reading .git by hand (the Chainguard build image may have no git binary).
const sh = (cmd: string) => {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || undefined
  } catch {
    return undefined
  }
}
function readGit(): { sha?: string; tag?: string; branch?: string } {
  try {
    let dir = '.git'
    if (!existsSync(dir)) return {}
    if (statSync(dir).isFile()) dir = readFileSync(dir, 'utf8').match(/^gitdir: (.*)$/m)?.[1] ?? dir // worktree
    const common = existsSync(join(dir, 'commondir')) ? resolve(dir, readFileSync(join(dir, 'commondir'), 'utf8').trim()) : dir
    const packed = existsSync(join(common, 'packed-refs')) ? readFileSync(join(common, 'packed-refs'), 'utf8') : ''
    const ref = (name: string) => {
      const loose = join(common, name)
      if (existsSync(loose)) return readFileSync(loose, 'utf8').trim()
      return packed.match(new RegExp(`^([0-9a-f]{40}) ${name}$`, 'm'))?.[1]
    }
    const head = readFileSync(join(dir, 'HEAD'), 'utf8').trim()
    const branch = head.startsWith('ref: ') ? head.slice(5).replace('refs/heads/', '') : undefined
    const sha = branch ? ref(head.slice(5)) : head
    // A tag matches if it points at HEAD directly, via a peeled packed-refs line, or via a loose annotated tag object.
    const tags: string[] = []
    const lines = packed.split('\n')
    lines.forEach((l, i) => {
      const m = l.match(/^([0-9a-f]{40}) refs\/tags\/(.+)$/)
      if (m && (m[1] === sha || lines[i + 1] === `^${sha}`)) tags.push(m[2])
    })
    const tagDir = join(common, 'refs/tags')
    for (const t of existsSync(tagDir) ? readdirSync(tagDir) : []) {
      const target = readFileSync(join(tagDir, t), 'utf8').trim()
      if (target === sha) tags.push(t)
      else {
        const obj = join(common, 'objects', target.slice(0, 2), target.slice(2))
        if (existsSync(obj) && inflateSync(readFileSync(obj)).toString().includes(`object ${sha}\n`)) tags.push(t)
      }
    }
    return { sha, tag: tags.at(-1), branch }
  } catch {
    return {}
  }
}
const git = readGit()
const BUILD_INFO = {
  commit: process.env.GIT_SHA || sh('git rev-parse HEAD') || git.sha || 'unknown',
  tag: process.env.GIT_TAG || sh('git tag --points-at HEAD --sort=-creatordate')?.split('\n')[0] || git.tag || '',
  describe: sh('git describe --tags --always --dirty') || '',
  branch: process.env.GIT_BRANCH || sh('git rev-parse --abbrev-ref HEAD') || git.branch || '',
  builtAt: new Date().toISOString(),
}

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
  define: { __BUILD_INFO__: JSON.stringify(BUILD_INFO) },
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
