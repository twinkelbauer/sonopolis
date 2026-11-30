// Compiles every Faust DSP in src/audio/faust/dsp/ to WebAssembly with faustwasm's own compiler
// (runs inside Node, no native Faust install needed). Output per DSP in src/audio/faust/build/<name>/:
// dsp-module.wasm and dsp-meta.json, loaded at runtime by src/audio/faust/loader.ts.
// The artifacts are committed, so the browser never needs the 6.8 MB libfaust compiler.
//
//   npm run faust            compile all
//   npm run faust -- bell    compile one
import { readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const DSP_DIR = 'src/audio/faust/dsp'
const OUT_DIR = 'src/audio/faust/build'
const CLI = resolve('node_modules/@grame/faustwasm/scripts/faust2wasm.js')

const only = process.argv.slice(2)
const names = readdirSync(DSP_DIR)
  .filter((f) => f.endsWith('.dsp'))
  .map((f) => f.replace(/\.dsp$/, ''))
  .filter((n) => !only.length || only.includes(n))

if (!names.length) {
  console.error(`[faust] nothing to compile in ${DSP_DIR}${only.length ? ` matching ${only.join(', ')}` : ''}`)
  process.exit(1)
}

for (const name of names) {
  console.log(`[faust] ${name}`)
  // -I makes shared .lib files in the dsp folder importable; -no-template skips the demo HTML.
  execFileSync(process.execPath, [CLI, `${DSP_DIR}/${name}.dsp`, `${OUT_DIR}/${name}`, '-no-template', '-I', DSP_DIR], {
    stdio: 'inherit',
  })
}
