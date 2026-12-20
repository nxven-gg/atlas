import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { ImagePlus, ScanLine } from 'lucide-react'
import { readInvite } from './invite'

function scan(source: HTMLVideoElement | ImageBitmap, width: number, height: number) {
  const scale = Math.min(1, 960 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return jsQR(data.data, data.width, data.height, { inversionAttempts: 'dontInvert' })?.data
}

export function Scanner({ join }: { join: (invite: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState(false)
  const live = useRef(true)
  function open(text: string) {
    if (!live.current) return
    const invite = readInvite(text)
    if (!invite) return setError('Use a current ATLAS drive QR or invitation link.')
    live.current = false
    join(invite)
  }
  useEffect(() => {
    live.current = true
    const view = video.current!
    let camera: MediaStream | undefined, timer = 0
    async function start() {
      try {
        camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } }, audio: false,
        })
        if (!live.current) return camera.getTracks().forEach(track => track.stop())
        view.srcObject = camera
        await view.play()
        if (!live.current) return
        timer = window.setInterval(() => {
          if (document.hidden || view.readyState < 2 || !view.videoWidth) return
          const data = scan(view, view.videoWidth, view.videoHeight)
          if (data) open(data)
        }, 250)
      } catch {
        camera?.getTracks().forEach(track => track.stop())
        if (live.current) setBlocked(true)
      }
    }
    void start()
    return () => {
      live.current = false
      clearInterval(timer)
      camera?.getTracks().forEach(track => track.stop())
      view.srcObject = null
    }
  }, [])
  async function upload(file: File) {
    try {
      if (file.size > 15_000_000) throw new Error()
      const image = await createImageBitmap(file)
      try { open(scan(image, image.width, image.height) ?? '') }
      finally { image.close() }
    } catch { setError('Cannot read this image. Try another QR screenshot.') }
  }
  return <>
    {blocked ? <p className="muted">Camera unavailable. Choose a QR image or paste the drive link.</p> :
      <div className="drive-camera"><video ref={video} muted playsInline autoPlay /><ScanLine /></div>}
    <label className="qr-upload"><ImagePlus size={19} /> Choose QR image
      <input type="file" accept="image/*" aria-label="Choose QR image"
        onChange={e => { const file = e.target.files?.[0]; if (file) void upload(file); e.target.value = '' }} />
    </label>
    <form className="drive-link" onSubmit={e => { e.preventDefault(); open(link) }}>
      <input value={link} aria-label="Drive link" autoComplete="off" spellCheck={false} placeholder="Paste drive link"
        onChange={e => setLink(e.target.value)} />
      <button disabled={!link.trim()} className="link">Open</button>
    </form>
    {error && <p role="alert" className="warning">{error}</p>}
  </>
}
