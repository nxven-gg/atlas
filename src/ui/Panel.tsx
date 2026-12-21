import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronLeft, X } from 'lucide-react'

export type Screen =
  | 'Settings'
  | 'Trip history'
  | 'Share your drive'
  | 'Offline maps'
  | 'Highway services'
  | 'Voice studio'
  | 'Themes'
  | 'Vehicle'
  | 'Camera'
  | 'Live Road'
  | 'Plan a drive'
  | 'Saved places'
  | 'Set home'
  | 'Set work'
  | 'Route details'
  | 'Map credits'
  | 'Install ATLAS'
export function Panel({
  title,
  close,
  back,
  children,
}: {
  title: Screen
  close: () => void
  back?: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const panel = dialog.current!
    panel.showModal()
    const observer = new ResizeObserver(() => {
      panel.parentElement?.style.setProperty('--sheet-height', panel.offsetHeight + 'px')
    })
    observer.observe(panel)
    return () => {
      observer.disconnect()
      panel.close()
    }
  }, [])
  useEffect(() => {
    dialog.current?.querySelector('.panel-content')?.scrollTo(0, 0)
    dialog.current?.querySelector<HTMLInputElement>('[data-current-input]')?.focus({ preventScroll: true })
  }, [title])
  return (
    <dialog
      ref={dialog}
      className={'sheet ' + (title === 'Camera' || title === 'Vehicle' ? 'compact' : '')}
      aria-labelledby="sheet-heading"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="sheet-body">
        <header>
          {back && (
            <button className="bare" onClick={back} aria-label="Back">
              <ChevronLeft />
            </button>
          )}
          <h2 id="sheet-heading">{title}</h2>
          <button className="bare" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        <div className="panel-content">{children}</div>
      </div>
    </dialog>
  )
}
