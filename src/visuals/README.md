# visuals/ — signals → 3D (React Three Fiber)

**Reads:** `getSignal()` inside `useFrame` (never `useSignal` in 3D, because it re-renders React) · **Entry:** `Scene.tsx`

- **New layer:** create `layers/<Name>.tsx`, then add one line to `layers/index.tsx`.
- **Post FX:** `post/Effects.tsx` (bloom, noise, vignette).
- Helpers: `@react-three/drei` (Float, Sparkles, Text, Environment, shaderMaterial…).
