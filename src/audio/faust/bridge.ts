import * as Tone from 'tone'

/**
 * The raw Web Audio context under Tone's wrapper (standardized-audio-context). faustwasm builds
 * native AudioWorkletNodes, which need the native context.
 * Relies on a private field; if it ever vanishes, the fallback is to register the processor through
 * `Tone.getContext().addAudioWorkletModule()` and speak faustwasm's port protocol by hand.
 */
export function nativeContext(): AudioContext {
  const raw = Tone.getContext().rawContext as unknown as { _nativeContext?: AudioContext }
  if (!raw._nativeContext) throw new Error('[faust] cannot reach the native AudioContext under Tone (standardized-audio-context internals changed)')
  return raw._nativeContext
}

/**
 * Lets a native AudioNode feed the Tone graph. Tone's wrapper refuses native nodes in connect(), and it
 * silently drops the outgoing connections of a node that has no tracked (wrapped) input. So the native
 * node connects straight into the Gain's native node, and a silent Tone.Signal keeps the Gain "active".
 */
export interface Bridge {
  output: Tone.ToneAudioNode
  attach(node: AudioNode): void
  dispose(): void
}

export function createBridge(): Bridge {
  const gain = new Tone.Gain(1)
  const keepAlive = new Tone.Signal(0).connect(gain)
  let native: AudioNode | null = null
  return {
    output: gain,
    attach(node) {
      const target = (gain.input as unknown as { _nativeAudioNode?: AudioNode })._nativeAudioNode
      if (!target) throw new Error('[faust] cannot reach the native GainNode under Tone (standardized-audio-context internals changed)')
      node.connect(target)
      native = node
    },
    dispose() {
      native?.disconnect()
      keepAlive.dispose()
      gain.dispose()
    },
  }
}
