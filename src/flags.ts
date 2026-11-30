/**
 * Switch off other teams' parts to work in isolation.
 *  - CLI (whole dev server): npm run dev -- --no-map --no-data
 *  - URL (one browser tab):  ?nomap&nodata
 */
export type Feature = 'map' | 'data' | 'debug' | 'rack'

const fromCli = (import.meta.env.VITE_DISABLE ?? '').split(',')
const params = new URLSearchParams(location.search)

export const isEnabled = (f: Feature) => !fromCli.includes(f) && !params.has(`no${f}`)
