import { useEffect, useState } from 'react'
import { playSplashBling } from '../audio/splashBling'

/**
 * Easter egg: type the Konami code (↑ ↑ ↓ ↓ ← → ← → B A) anywhere and ride the "Grüne Welle":
 * the city sweeps through a green rainbow, a banner drops in, and a rising arpeggio pans across.
 */
const CODE = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']
const DURATION_MS = 6000

function fanfare() {
  const notes = 14
  for (let i = 0; i < notes; i++) {
    const t = i / (notes - 1)
    // up the scale, then a final high sparkle
    setTimeout(() => playSplashBling(-0.8 + 1.6 * t, Math.min(0.99, t)), i * 90)
  }
  setTimeout(() => playSplashBling(0, 0.99), notes * 90 + 260)
}

export function EasterEgg() {
  const [active, setActive] = useState(false)

  useEffect(() => {
    let pos = 0
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
      pos = key === CODE[pos] ? pos + 1 : key === CODE[0] ? 1 : 0
      if (pos < CODE.length) return
      pos = 0
      setActive(true)
      fanfare()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!active) return
    document.body.classList.add('green-wave')
    const id = setTimeout(() => setActive(false), DURATION_MS)
    return () => {
      clearTimeout(id)
      document.body.classList.remove('green-wave')
    }
  }, [active])

  if (!active) return null
  return (
    <div className="green-wave__banner" aria-live="polite">
      <span>🚦</span> GRÜNE WELLE <span>🚦</span>
    </div>
  )
}
