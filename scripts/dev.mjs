// `npm run dev -- --no-map --no-data`: start Vite with parts of the app switched off.
// The --no-<feature> flags are taken out here (Vite rejects unknown options) and passed to the app as VITE_DISABLE.
import { spawn } from 'node:child_process'

const FEATURES = ['map', 'data', 'debug', 'rack']
const args = process.argv.slice(2)
const isFlag = (a) => FEATURES.some((f) => a === `--no-${f}`)
const disabled = args.filter(isFlag).map((a) => a.slice(5))

if (disabled.length) console.log(`[dev] disabled: ${disabled.join(', ')}`)

const vite = spawn('vite', args.filter((a) => !isFlag(a)), {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, VITE_DISABLE: disabled.join(',') },
})
vite.on('exit', (code) => process.exit(code ?? 0))
