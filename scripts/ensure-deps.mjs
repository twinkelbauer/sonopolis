// Runs `npm install` when package.json or package-lock.json changed since the
// last install. Called from git hooks (.githooks/) and before `npm run dev`.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'

// The Docker image installs its own deps with `npm ci`, so it opts out.
if (process.env.SKIP_ENSURE_DEPS) process.exit(0)

const stampFile = 'node_modules/.deps-hash'
const hash = createHash('sha256')
for (const f of ['package.json', 'package-lock.json']) {
  if (existsSync(f)) hash.update(readFileSync(f))
}
const current = hash.digest('hex')
const previous = existsSync(stampFile) ? readFileSync(stampFile, 'utf8').trim() : ''

if (current !== previous) {
  console.log('[ensure-deps] dependencies changed, running npm install...')
  execSync('npm install', { stdio: 'inherit' })
  writeFileSync(stampFile, current)
}
