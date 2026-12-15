import { useEffect } from 'react'

export function useKeepScreenOn(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return
    let lock: WakeLockSentinel | undefined
    let closed = false
    let requesting = false
    async function acquire() {
      if (document.hidden || requesting || (lock && !lock.released)) return
      requesting = true
      try {
        const next = await navigator.wakeLock.request('screen')
        if (closed) await next.release()
        else lock = next
      } catch {
        // The browser can decline a wake lock in battery saver mode.
      } finally {
        requesting = false
      }
    }
    document.addEventListener('visibilitychange', acquire)
    void acquire()
    return () => {
      closed = true
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release().catch(() => {})
    }
  }, [active])
}
