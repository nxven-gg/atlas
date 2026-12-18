import { mapsDestination, mapsShortLink } from '../src/navigation/mapsLinks.ts'

// Standalone Worker entry point. Read the redirect header only. Never fetch
// the destination, relay response bodies or follow arbitrary redirect chains.
export async function resolveMapsLink(input: string) {
  if (input.length > 200 || !URL.canParse(input)) return
  const link = mapsShortLink(new URL(input))
  if (!link) return
  const response = await fetch(link, {
    redirect: 'manual', signal: AbortSignal.timeout(5000),
  })
  await response.body?.cancel()
  const target = response.headers.get('location')
  if (!target || response.status < 300 || response.status >= 400) return
  const url = new URL(target, link)
  if (mapsDestination(url)) return url.href
}

export default {
  async fetch(request: Request, env: { ATLAS_ORIGIN: string }) {
    const origin = request.headers.get('Origin')
    if (!origin || origin !== env.ATLAS_ORIGIN || request.method !== 'POST')
      return new Response(null, { status: 403 })
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store',
      'Content-Type': 'text/plain;charset=utf-8', 'Vary': 'Origin',
    }
    if (Number(request.headers.get('content-length') ?? Infinity) > 200)
      return new Response(null, { status: 413, headers })
    try {
      const url = await resolveMapsLink(await request.text())
      if (url) return new Response(url, { headers })
    } catch {
      // Network failures use the same address fallback as an expired link.
    }
    return new Response(null, { status: 422, headers })
  },
}
