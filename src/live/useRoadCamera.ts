import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { detectMarkings, stabilize, type Markings } from './markings'
import { openingHeight } from './opening'
import type { TurnPreview } from './overlay'
import type { Maneuver } from '../types'

function cameraError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return 'Allow camera access in your browser settings, then reopen Live Road.'
    if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') return 'No rear camera found on this device.'
  }
  return 'Camera unavailable. Close other camera apps and try again while parked.'
}

export function useRoadCamera(close: () => void, allLanes: boolean, turn?: TurnPreview) {
  const onClose = useEffectEvent(close)
  const video = useRef<HTMLVideoElement>(null)
  const [opening, setOpening] = useState<{ step: Maneuver; height: number; frames: number; missed: number }>()
  const analyzeLayout = useEffectEvent((frame: ImageData) => {
    const height = turn && openingHeight(frame, turn.side)
    setOpening(old => {
      if (!turn) return undefined
      if (height == null) {
        // Bridge a couple of frames of glare, never a change of maneuver.
        if (old?.step === turn.step && old.frames >= 3 && old.missed < 2)
          return { ...old, missed: old.missed + 1 }
        return undefined
      }
      if (!old || old.step !== turn.step || Math.abs(height - old.height) > 0.05)
        return { step: turn.step, height, frames: 1, missed: 0 }
      return { step: turn.step, height: old.height * 0.75 + height * 0.25, frames: old.frames + 1, missed: 0 }
    })
    return detectMarkings(frame, allLanes)
  })
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [road, setRoad] = useState<Markings>()
  useEffect(() => {
    const view = video.current!
    const buffer = document.createElement('canvas')
    const ctx = buffer.getContext('2d', { willReadFrequently: true })
    let stream: MediaStream | undefined
    let ended = false, timer = 0, lastFrame = -1, lastSeen = 0
    let previous: Markings | undefined
    let matches = 0

    function stop() {
      ended = true
      clearInterval(timer)
      stream?.getTracks().forEach(track => track.stop())
      view.srcObject = null
    }
    function leave() {
      stop()
      onClose()
    }
    function visibility() {
      if (document.hidden) leave()
    }
    function fail(message: string) {
      if (ended) return
      stop()
      setRoad(undefined)
      setError(message)
    }
    function interrupted() {
      fail('The camera stopped. Return to navigation and reopen Live Road while parked.')
    }
    function resetMarkings() {
      previous = undefined
      matches = 0
      setRoad(undefined)
    }
    function reset() {
      resetMarkings()
      setOpening(undefined)
    }
    function analyze() {
      const now = performance.now()
      if (view.readyState < 2 || !view.videoWidth || !view.videoHeight || !view.clientWidth || !view.clientHeight ||
          lastFrame === view.currentTime || view.paused) {
        if (now - lastSeen > 350) {
          reset()
          setReady(false)
        }
        if (now - lastSeen > 3500) interrupted()
        return
      }
      lastFrame = view.currentTime
      lastSeen = now
      setReady(true)
      if (!ctx) return
      // Reproduce object-fit: cover, including the crop after phone rotation.
      const scale = Math.max(view.clientWidth / view.videoWidth, view.clientHeight / view.videoHeight)
      const width = view.clientWidth / scale, height = view.clientHeight / scale
      const rows = Math.round(320 * height / width)
      if (buffer.height !== rows || buffer.width !== 320) {
        buffer.width = 320
        buffer.height = rows
        reset()
      }
      try {
        ctx.drawImage(view, (view.videoWidth - width) / 2, (view.videoHeight - height) / 2,
          width, height, 0, 0, buffer.width, buffer.height)
        const found = analyzeLayout(ctx.getImageData(0, 0, buffer.width, buffer.height))
        if (!found) return resetMarkings()
        const smoothed = stabilize(previous, found)
        previous = smoothed ?? found
        matches = smoothed ? matches + 1 : 1
        setRoad(matches >= 3 ? previous : undefined)
      } catch {
        reset()
      }
    }
    async function start() {
      try {
        const camera = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { exact: 'environment' }, width: { ideal: 1280 }, frameRate: { ideal: 24 } },
        })
        if (ended) return camera.getTracks().forEach(track => track.stop())
        stream = camera
        const track = camera.getVideoTracks()[0]
        if (!track || track.getSettings().facingMode === 'user') return interrupted()
        track.addEventListener('ended', interrupted)
        track.addEventListener('mute', interrupted)
        view.srcObject = camera
        lastSeen = performance.now()
        timer = window.setInterval(analyze, 110)
        await view.play()
      } catch (error) {
        fail(cameraError(error))
      }
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', leave)
    window.addEventListener('resize', reset)
    view.addEventListener('error', interrupted)
    if (document.hidden) leave()
    else void start()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('resize', reset)
      view.removeEventListener('error', interrupted)
      stop()
    }
  }, [])
  const openingY = opening && opening.step === turn?.step && opening.frames >= 3 ? opening.height : undefined
  return { video, road, error, ready, openingY }
}
