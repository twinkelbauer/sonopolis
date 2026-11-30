// Supply-chain pin check. Every base image (`FROM`), every compose image that isn't built here and every
// GitHub Action (`uses:`) must be pinned to a sha256 digest / commit SHA, never a floating tag (see CLAUDE.md).
//
//   node scripts/image-pins.mjs          check; exits 1 with file:line messages (pre-commit hook + CI `pins` job)
//   node scripts/image-pins.mjs update   re-resolve every pinned FROM tag from its registry and rewrite the digest
//
// Chainguard's free tier only serves `latest`/`latest-dev` tags, so the tag stays as a readable label and the
// digest does the pinning: FROM cgr.dev/chainguard/node:latest-dev@sha256:<index digest>.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const DIGEST = /@sha256:[0-9a-f]{64}\b/
const FROM = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i
const USES = /^\s*-?\s*uses:\s*["']?([^\s"'#]+)/
const OCI_ACCEPT = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ')

const list = (dir, re) => {
  try { return readdirSync(dir).filter((f) => re.test(f)).map((f) => join(dir, f)) } catch { return [] }
}
const dockerfiles = [...list('.', /^Dockerfile/), ...list('server', /^Dockerfile/)]
const composeFiles = list('.', /^(docker-)?compose.*\.ya?ml$/)
const workflows = list('.github/workflows', /\.ya?ml$/)
const lines = (file) => readFileSync(file, 'utf8').split('\n')

// [{ file, line (0-based), ref }] for every FROM that names a real image (not a stage, not scratch, not an ARG).
function fromRefs(file) {
  const stages = new Set()
  const out = []
  lines(file).forEach((text, i) => {
    const m = FROM.exec(text)
    if (!m) return
    const [, ref, stage] = m
    if (stage) stages.add(stage.toLowerCase())
    if (ref === 'scratch' || ref.startsWith('$') || stages.has(ref.toLowerCase())) return
    out.push({ file, line: i, ref })
  })
  return out
}

function check() {
  const problems = []
  for (const file of dockerfiles) {
    for (const { line, ref } of fromRefs(file)) {
      if (!DIGEST.test(ref)) problems.push(`${file}:${line + 1}: FROM ${ref} is not pinned to a @sha256 digest`)
    }
  }
  for (const file of composeFiles) {
    // Minimal walk: services are 2-space keys under `services:`, their fields 4-space keys.
    let inServices = false
    let service = null
    const services = new Map()
    lines(file).forEach((text, i) => {
      if (/^\S/.test(text)) { inServices = /^services:/.test(text); service = null; return }
      if (!inServices) return
      const s = /^  ([\w.-]+):/.exec(text)
      if (s) { service = { name: s[1], build: false }; services.set(s[1], service); return }
      if (!service) return
      if (/^    build:/.test(text)) service.build = true
      const img = /^    image:\s*["']?([^\s"'#]+)/.exec(text)
      if (img) { service.image = img[1]; service.line = i }
    })
    for (const s of services.values()) {
      if (s.image && !s.build && !DIGEST.test(s.image)) {
        problems.push(`${file}:${s.line + 1}: service ${s.name} pulls ${s.image} without a @sha256 digest`)
      }
    }
  }
  for (const file of workflows) {
    lines(file).forEach((text, i) => {
      const m = USES.exec(text)
      if (!m) return
      const ref = m[1]
      if (ref.startsWith('./') || ref.startsWith('docker://')) return
      if (!/@[0-9a-f]{40}$/.test(ref)) problems.push(`${file}:${i + 1}: uses: ${ref} is not pinned to a commit SHA`)
    })
  }
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error('\nPin by digest (see CLAUDE.md). Refresh existing pins with: node scripts/image-pins.mjs update')
    process.exit(1)
  }
  console.log(`[image-pins] ok: ${dockerfiles.length} Dockerfile(s), ${composeFiles.length} compose file(s), ${workflows.length} workflow(s)`)
}

// host/repo:tag@digest -> { host, repo, tag }. Docker Hub shorthand (`node:24`, `library/...`) handled too.
function parseRef(ref) {
  const [withoutDigest] = ref.split('@')
  const parts = withoutDigest.split('/')
  const hasHost = parts.length > 1 && /[.:]/.test(parts[0]) || parts[0] === 'localhost'
  const host = hasHost ? parts.shift() : 'registry-1.docker.io'
  if (!hasHost && parts.length === 1) parts.unshift('library')
  const last = parts.pop()
  const colon = last.lastIndexOf(':')
  const tag = colon === -1 ? 'latest' : last.slice(colon + 1)
  parts.push(colon === -1 ? last : last.slice(0, colon))
  return { host, repo: parts.join('/'), tag }
}

async function resolveDigest(ref) {
  const { host, repo, tag } = parseRef(ref)
  const base = `https://${host}/v2/`
  const headers = { Accept: OCI_ACCEPT }
  const probe = await fetch(base)
  if (probe.status === 401) {
    // Bearer realm="https://cgr.dev/token",service="cgr.dev"
    const auth = probe.headers.get('www-authenticate') ?? ''
    const realm = /realm="([^"]+)"/.exec(auth)?.[1]
    const service = /service="([^"]+)"/.exec(auth)?.[1]
    if (!realm) throw new Error(`${host}: unsupported auth challenge: ${auth}`)
    const url = new URL(realm)
    if (service) url.searchParams.set('service', service)
    url.searchParams.set('scope', `repository:${repo}:pull`)
    const tok = await (await fetch(url)).json()
    headers.Authorization = `Bearer ${tok.token ?? tok.access_token}`
  }
  const res = await fetch(`${base}${repo}/manifests/${tag}`, { method: 'HEAD', headers })
  if (!res.ok) throw new Error(`${ref}: HTTP ${res.status} from ${host}`)
  const digest = res.headers.get('docker-content-digest')
  if (!digest) throw new Error(`${ref}: registry sent no docker-content-digest`)
  return digest
}

async function update() {
  const cache = new Map()
  let changed = 0
  for (const file of dockerfiles) {
    const src = lines(file)
    for (const { line, ref } of fromRefs(file)) {
      if (!DIGEST.test(ref)) { console.error(`${file}:${line + 1}: ${ref} has no digest to update; pin it first`); continue }
      const key = ref.split('@')[0]
      if (!cache.has(key)) cache.set(key, await resolveDigest(ref))
      const next = cache.get(key)
      const current = DIGEST.exec(ref)[0].slice(1)
      if (current === next) { console.log(`${key}: unchanged (${next.slice(7, 19)})`); continue }
      src[line] = src[line].replace(current, next)
      changed++
      console.log(`${file}:${line + 1}: ${key} ${current.slice(7, 19)} -> ${next.slice(7, 19)}`)
    }
    writeFileSync(file, src.join('\n'))
  }
  console.log(changed ? `[image-pins] updated ${changed} pin(s); rebuild and commit` : '[image-pins] all pins current')
}

const mode = process.argv[2] ?? 'check'
if (mode === 'check') check()
else if (mode === 'update') await update()
else { console.error(`usage: node scripts/image-pins.mjs [check|update]`); process.exit(2) }
