export class UnsupportedRouteFormat extends Error {}

export function providerClient<T>(name: string, maxEntries: number, ttl: number, minGapMs = 1100) {
  let nextRequest = 0
  let blockedUntil = 0
  let queue = Promise.resolve()
  const cache = new Map<string, { value: T; expires: number }>()

  async function request(key: string, url: string, init: RequestInit, parse: (body: unknown) => T) {
    const { signal } = init
    signal?.throwIfAborted()
    const cached = cache.get(key)
    if (cached && cached.expires > Date.now()) return cached.value
    if (globalThis.navigator?.onLine === false) throw new Error('Connect to the internet and try again.')
    const busy = name + ' is busy. Please try again later.'
    if (Date.now() < blockedUntil) throw new Error(busy)
    if (nextRequest > Date.now())
      await new Promise((resolve) => setTimeout(resolve, nextRequest - Date.now()))
    signal?.throwIfAborted()
    nextRequest = Date.now() + minGapMs
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), 15000)
    const cancel = () => timeout.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      const response = await fetch(url, {
        ...init,
        signal: timeout.signal,
        credentials: 'omit',
        cache: 'no-store',
      })
      if (response.status === 429 || response.status === 503) {
        const retry = response.headers.get('Retry-After')
        const retryTime =
          retry && Number.isNaN(Number(retry)) ? Date.parse(retry) : Date.now() + Number(retry) * 1000
        blockedUntil = Math.max(Date.now() + 60_000, retryTime || 0)
        throw new Error(busy)
      }
      const binary = init.body instanceof Uint8Array
      if (!response.ok) {
        if (binary && (response.status === 415 || response.status === 406))
          throw new UnsupportedRouteFormat('Binary routes unsupported.')
        if (name === 'Valhalla' && (response.status === 400 || response.status === 404)) {
          const details = await response.json().catch(() => null)
          if (binary && details?.error_code === 100)
            throw new UnsupportedRouteFormat('Binary requests unsupported.')
          const message = String(details?.error || '')
          if (/distance.*(?:exceed|limit)|maximum.*distance/i.test(message))
            throw new Error('This trip exceeds the routing service’s distance limit. Plan it in shorter legs.')
          if (/no (?:suitable )?edges|road.*near/i.test(message))
            throw new Error('A stop is too far from a mapped road. Choose a nearby entrance on the map.')
          if (response.status === 400 || /no (?:path|route)/i.test(message))
            throw new Error('No driving route connects these places. Check both stops on the map.')
        }
        throw new Error(name + ' returned an error (' + response.status + '). Try again later.')
      }
      const value = parse(binary ? new Uint8Array(await response.arrayBuffer()) : await response.json())
      signal?.throwIfAborted()
      cache.delete(key)
      if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!)
      cache.set(key, { value, expires: Date.now() + ttl })
      return value
    } catch (error) {
      signal?.throwIfAborted()
      if (timeout.signal.aborted) throw new Error(name + ' timed out. Try again later.')
      if (error instanceof TypeError) throw new Error('Cannot reach ' + name + '. Check your connection.')
      if (error instanceof SyntaxError) throw new Error(name + ' returned unreadable data.')
      throw error
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    }
  }

  return (...args: Parameters<typeof request>) => {
    const pending = queue.then(() => request(...args))
    queue = pending.then(
      () => {},
      () => {},
    )
    return pending
  }
}
