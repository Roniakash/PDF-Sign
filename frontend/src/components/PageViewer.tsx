import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { previewPdfPage } from '../api'
import { ZoomIcon } from './ZoomIcon'

interface PageViewerProps {
  file: File
  /** Selected page: its original zero-based number, and where it is in the new order */
  page: number
  index: number
  total: number
  /** Small picture shown until the sharp one arrives */
  thumb: string | null | undefined
  fullScreen: boolean
  onFullScreen: (open: boolean) => void
  /** Show the page before (-1) or after (+1) in the new order */
  onStep: (delta: number) => void
}

interface Sharp {
  image: string
  dpi: number
  w: number // points
  h: number
}

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4] // 1 = the whole page fits
const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1]
const DPI_STEPS = [110, 165, 220, 330]
const MAX_PIXELS = 4500 // longest side, so a poster-sized page isn't drawn enormous
const CACHE_PAGES = 16

const Line = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)

/**
 * Large view of one page with zoom and full screen. The zoom level is kept from
 * page to page. Give it a `key` per file: it caches the pages it has drawn.
 */
export const PageViewer: React.FC<PageViewerProps> = ({ file, page, index, total, thumb, fullScreen, onFullScreen, onStep }) => {
  const bodyRef = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [pages, setPages] = useState<ReadonlyMap<number, Sharp>>(new Map())
  const [failed, setFailed] = useState<number | null>(null)
  const [thumbSize, setThumbSize] = useState<{ src: string; w: number; h: number } | null>(null)

  // Space for the page. The outer size is used, so scrollbars don't change what "fit" means.
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const measure = () => setAvail({ w: Math.max(el.offsetWidth - 34, 0), h: Math.max(el.offsetHeight - 34, 0) })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The thumbnail's shape stands in for the page's until the real size is known
  useEffect(() => {
    if (!thumb) return
    let live = true
    const img = new Image()
    img.onload = () => {
      if (live) setThumbSize({ src: thumb, w: img.naturalWidth, h: img.naturalHeight })
    }
    img.src = thumb
    return () => {
      live = false
    }
  }, [thumb])

  const sharp = pages.get(page)
  const size = sharp ?? (thumbSize && thumbSize.src === thumb ? thumbSize : null)
  const fit = size && avail.w > 0 && avail.h > 0 ? Math.min(avail.w / size.w, avail.h / size.h) : 0
  const image = sharp?.image ?? thumb

  // Resolution needed for the page at its current size on screen
  const visible = avail.w > 0 && avail.h > 0 // false while hidden on small screens
  const pixelsPerPoint = sharp ? fit * zoom * Math.min(window.devicePixelRatio || 1, 2) : 0
  const step = DPI_STEPS.find((d) => d >= pixelsPerPoint * 72) ?? DPI_STEPS[DPI_STEPS.length - 1]
  const wanted = sharp ? Math.min(step, Math.floor((MAX_PIXELS * 72) / Math.max(sharp.w, sharp.h))) : DPI_STEPS[0]
  const needed = visible && (!sharp || sharp.dpi < wanted)

  useEffect(() => {
    if (!needed) return
    const ctrl = new AbortController()
    // Short wait, so stepping or zooming quickly doesn't send the PDF for every stop on the way
    const timer = setTimeout(() => {
      setFailed(null)
      previewPdfPage(file, page, wanted, ctrl.signal)
        .then((p) => {
          if (ctrl.signal.aborted) return
          setPages((prev) => {
            const next = new Map(prev)
            next.delete(page)
            next.set(page, { image: p.image, dpi: wanted, w: p.page_width, h: p.page_height })
            if (next.size > CACHE_PAGES) next.delete(next.keys().next().value as number) // oldest
            return next
          })
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setFailed(page)
        })
    }, 150)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [file, page, wanted, needed])

  // ── Zoom ──
  const anchor = useRef<{ x: number; y: number } | null>(null)
  const changeZoom = (next: number) => {
    const el = bodyRef.current
    if (next === zoom || !el) return
    // Keep the point in the middle of the view where it is
    anchor.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    }
    setZoom(next)
  }
  const zoomIn = () => changeZoom(ZOOM_STEPS.find((s) => s > zoom) ?? zoom)
  const zoomOut = () => changeZoom([...ZOOM_STEPS].reverse().find((s) => s < zoom) ?? zoom)

  useLayoutEffect(() => {
    const el = bodyRef.current
    const a = anchor.current
    anchor.current = null
    if (!el || !a) return
    el.scrollLeft = a.x * el.scrollWidth - el.clientWidth / 2
    el.scrollTop = a.y * el.scrollHeight - el.clientHeight / 2
  }, [zoom])

  // Another page starts at its top
  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }, [page])

  const actions = useRef({ zoomIn, zoomOut, changeZoom, onStep, onFullScreen })
  useEffect(() => {
    actions.current = { zoomIn, zoomOut, changeZoom, onStep, onFullScreen }
  })

  // Ctrl + mouse wheel zooms (non-passive listener, to stop the browser's own zoom)
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (e.deltaY < 0) actions.current.zoomIn()
      else if (e.deltaY > 0) actions.current.zoomOut()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Full screen: keyboard control, and the page behind doesn't scroll
  useEffect(() => {
    if (!fullScreen) return
    const before = document.activeElement
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    bodyRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const a = actions.current
      if (e.key === 'Escape') a.onFullScreen(false)
      else if (e.key === 'ArrowLeft') a.onStep(-1)
      else if (e.key === 'ArrowRight') a.onStep(1)
      else if (e.key === '+' || e.key === '=') a.zoomIn()
      else if (e.key === '-') a.zoomOut()
      else if (e.key === '0') a.changeZoom(1)
      else return
      e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      if (before instanceof HTMLElement) before.focus({ preventScroll: true })
    }
  }, [fullScreen])

  return (
    <section
      className={`preview-card page-viewer ${fullScreen ? 'maximized' : ''}`}
      role={fullScreen ? 'dialog' : undefined}
      aria-modal={fullScreen || undefined}
      aria-label="Selected page"
    >
      <div className="page-viewer-bar">
        <div className="page-viewer-nav">
          <button type="button" className="zoom-btn" onClick={() => onStep(-1)} disabled={index === 0} aria-label="Previous page" title="Previous page">
            <Line d="M15 18l-6-6 6-6" />
          </button>
          <span aria-live="polite">
            <strong>
              {index + 1} / {total}
            </strong>
            {page !== index && <small>Was page {page + 1}</small>}
          </span>
          <button type="button" className="zoom-btn" onClick={() => onStep(1)} disabled={index === total - 1} aria-label="Next page" title="Next page">
            <Line d="M9 6l6 6-6 6" />
          </button>
        </div>
        <div className="zoom-controls" role="group" aria-label="Zoom">
          <button type="button" className="zoom-btn" onClick={zoomOut} disabled={zoom <= ZOOM_STEPS[0]} aria-label="Zoom out" title="Zoom out (Ctrl + scroll)">
            <ZoomIcon sign="-" />
          </button>
          <button type="button" className="zoom-level" onClick={() => changeZoom(1)} aria-label={`Zoom ${Math.round(zoom * 100)}%, click to fit page`} title="Fit page">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" className="zoom-btn" onClick={zoomIn} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in (Ctrl + scroll)">
            <ZoomIcon sign="+" />
          </button>
        </div>
        <button
          type="button"
          className="zoom-btn"
          onClick={() => onFullScreen(!fullScreen)}
          aria-label={fullScreen ? 'Close full screen' : 'Full screen'}
          title={fullScreen ? 'Close full screen (Esc)' : 'Full screen'}
        >
          <Line d={fullScreen ? 'M18 6L6 18M6 6l12 12' : 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7'} />
        </button>
      </div>

      <div className="page-viewer-body" ref={bodyRef} tabIndex={0} role="region" aria-label="Page view, scrollable">
        {image && size && fit > 0 ? (
          <div className="zoom-stage" style={{ width: size.w * fit * zoom, height: size.h * fit * zoom }}>
            <img src={image} alt={`Page ${page + 1}`} className="preview-pdf-img" draggable={false} />
          </div>
        ) : failed !== page ? (
          <div className="spinner page-viewer-wait" />
        ) : null}
      </div>
      {failed === page && needed && <p className="page-viewer-note">A sharp preview of this page could not be loaded.</p>}
    </section>
  )
}
