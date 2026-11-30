import type { FaustDspMeta, FaustMonoAudioWorkletNode, FaustUIItem } from '@grame/faustwasm'
import { nativeContext } from './bridge'

/**
 * Loads a precompiled Faust DSP (see scripts/faust-build.mjs) as a native AudioWorkletNode.
 * Only the small faustwasm runtime is imported, lazily, never the compiler.
 */
export type FaustName = keyof typeof ASSETS

// `new URL(literal, import.meta.url)` lets Vite hash and emit the files as assets.
const ASSETS = {
  bell: {
    wasm: new URL('./build/bell/dsp-module.wasm', import.meta.url),
    meta: new URL('./build/bell/dsp-meta.json', import.meta.url),
  },
  bass: {
    wasm: new URL('./build/bass/dsp-module.wasm', import.meta.url),
    meta: new URL('./build/bass/dsp-meta.json', import.meta.url),
  },
  plucks: {
    wasm: new URL('./build/plucks/dsp-module.wasm', import.meta.url),
    meta: new URL('./build/plucks/dsp-meta.json', import.meta.url),
  },
}

export interface FaustInstrument {
  node: FaustMonoAudioWorkletNode
  /** Parameter address by label, e.g. paths['b0/freq'] → '/sonobell/b0_freq'. */
  paths: Record<string, string>
  meta: FaustDspMeta
}

const modules = new Map<FaustName, Promise<{ module: WebAssembly.Module; meta: FaustDspMeta }>>()

function loadModule(name: FaustName) {
  let p = modules.get(name)
  if (!p) {
    const { wasm, meta } = ASSETS[name]
    p = Promise.all([
      // compile() instead of compileStreaming(): no dependency on the server's wasm MIME type.
      fetch(wasm).then((r) => r.arrayBuffer()).then((buf) => WebAssembly.compile(buf)),
      fetch(meta).then((r) => r.json() as Promise<FaustDspMeta>),
    ]).then(([module, meta]) => ({ module, meta }))
    modules.set(name, p)
  }
  return p
}

function collectPaths(items: FaustUIItem[], out: Record<string, string>) {
  for (const item of items) {
    if ('items' in item) collectPaths(item.items, out)
    else out[item.label] = item.address
  }
  return out
}

export async function loadFaust(name: FaustName): Promise<FaustInstrument> {
  const [{ module, meta }, { FaustMonoDspGenerator }] = await Promise.all([loadModule(name), import('@grame/faustwasm')])
  // faustwasm registers each processor name once per context, so a second device reuses it.
  const node = await new FaustMonoDspGenerator().createNode(
    nativeContext(),
    meta.name,
    { module, json: JSON.stringify(meta), soundfiles: {} },
    false,
    undefined,
    `sonopolis-${name}`,
  )
  if (!node) throw new Error(`[faust] ${name}: AudioWorklet is not available in this browser`)
  return { node, paths: collectPaths(meta.ui, {}), meta }
}
