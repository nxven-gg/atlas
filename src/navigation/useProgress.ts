import { useState, useEffect } from 'react'
import { displayProgress, type Motion } from './motion'

// Limit DOM and MapLibre work to a short burst between fixes. Three.js
// samples the same projection on its own animation frame.
export function useProgress(motion: Motion) {
  const [, refresh] = useState(0)
  const { fixTimestamp, speed } = motion
  useEffect(() => {
    if (!fixTimestamp || !speed || speed < 0.8) return
    const timer = setInterval(() => {
      if (Date.now() - fixTimestamp >= 1250) clearInterval(timer)
      if (!document.hidden) refresh(n => n + 1)
    }, 125)
    return () => clearInterval(timer)
  }, [fixTimestamp, speed])
  return displayProgress(motion)
}
