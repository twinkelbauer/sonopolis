import { useControls } from 'leva'
import { useEffect } from 'react'

const info = __BUILD_INFO__
const ro = (value: string) => ({ value, editable: false })

/** Read-only "debug info" folder in the leva panel: which build is running and how the backend is doing. */
export function DebugInfo() {
  const [, set] = useControls(
    'debug info',
    () => ({
      deployed: ro(info.tag || '(untagged)'),
      commit: ro(info.commit.slice(0, 10)),
      describe: ro(info.describe || '-'),
      branch: ro(info.branch || '-'),
      built: ro(new Date(info.builtAt).toLocaleString()),
      mode: ro(import.meta.env.MODE),
      backend: ro('…'),
      'backend up': ro('…'),
      'ws clients': ro('…'),
      viewport: ro(`${innerWidth}×${innerHeight} @${devicePixelRatio}x`),
    }),
    { collapsed: true, order: -1 },
  )

  useEffect(() => {
    const poll = async () => {
      try {
        const h = await (await fetch('/api/health')).json()
        const up = h.uptimeSec as number
        set({
          backend: `${h.status}${h.warnings?.length ? `: ${h.warnings.join(', ')}` : ''} · mem ${Math.round(h.memUsedPct)}%`,
          'backend up': `${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m`,
          'ws clients': String(h.wsClients),
        })
      } catch {
        set({ backend: 'unreachable', 'backend up': '-', 'ws clients': '-' })
      }
    }
    poll()
    const id = setInterval(poll, 15_000)
    return () => clearInterval(id)
  }, [set])

  return null
}
