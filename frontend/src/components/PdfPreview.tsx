import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PagePreview, SigPosition } from '../types'
import { SignaturePositioner } from './SignaturePositioner'

/** State while the user is moving the signature on one page */
export interface AdjustState {
  preview: PagePreview // page rendered without the signature
  box: SigPosition
}

// Zoom levels, relative to "fit the page in the panel" (= 1)
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3]

interface PdfPreviewProps {
  previewImage: string | null           // base64 data URI of the current page
  pageSize: { w: number; h: number } | null // current page size in points
  onZoomChange: (zoom: number) => void
  isLoading: boolean
  currentPage: number
  totalPages: number
  onPageChange: (delta: number) => void
  mode: 'original' | 'signed'
  signedPdfUrl: string | null
  // Moving the signature on a single page
  canAdjust: boolean
  adjust: AdjustState | null
  adjustBusy: boolean
  sigUrl: string | null
  pageHasCustomPosition: boolean
  customPageCount: number
  onStartAdjust: () => void
  onAdjustChange: (box: SigPosition) => void
  onAdjustSave: () => void
  onAdjustReset: () => void
  onAdjustCancel: () => void
}

const MaximizeIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
)

const MinimizeIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="4 14 10 14 10 20" />
    <polyline points="20 10 14 10 14 4" />
    <line x1="14" y1="10" x2="21" y2="3" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
)

const ZoomOutIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
    <line x1="8" y1="11" x2="14" y2="11" />
  </svg>
)

const ZoomInIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
    <line x1="11" y1="8" x2="11" y2="14" />
    <line x1="8" y1="11" x2="14" y2="11" />
  </svg>
)

const MoveIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="5 9 2 12 5 15" />
    <polyline points="9 5 12 2 15 5" />
    <polyline points="15 19 12 22 9 19" />
    <polyline points="19 9 22 12 19 15" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <line x1="12" y1="2" x2="12" y2="22" />
  </svg>
)

const DocIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" y1="13" x2="8" y2="13" />
    <line x1="16" y1="17" x2="8" y2="17" />
    <polyline points="10 9 9 9 8 9" />
  </svg>
)

const ChevronLeft = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="15 18 9 12 15 6" />
  </svg>
)

const ChevronRight = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="9 18 15 12 9 6" />
  </svg>
)

export const PdfPreview: React.FC<PdfPreviewProps> = ({
  previewImage,
  pageSize,
  onZoomChange,
  isLoading,
  currentPage,
  totalPages,
  onPageChange,
  mode,
  signedPdfUrl,
  canAdjust,
  adjust,
  adjustBusy,
  sigUrl,
  pageHasCustomPosition,
  customPageCount,
  onStartAdjust,
  onAdjustChange,
  onAdjustSave,
  onAdjustReset,
  onAdjustCancel,
}) => {
  const adjusting = adjust !== null
  const [maximized, setMaximized] = useState(false)
  // The "ready" banner can be closed; it comes back for the next signed PDF
  const [bannerClosedFor, setBannerClosedFor] = useState<string | null>(null)

  // ── Zoom ──
  const [zoom, setZoom] = useState(1)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState({ w: 0, h: 0 }) // usable space inside the body, px
  const scrollAnchor = useRef<{ cx: number; cy: number } | null>(null)

  // Track the space available for the page
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const measure = () => {
      const cs = getComputedStyle(el)
      setAvail({
        w: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
        h: el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom),
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const changeZoom = (next: number) => {
    const z = Math.min(Math.max(next, ZOOM_STEPS[0]), ZOOM_STEPS[ZOOM_STEPS.length - 1])
    if (z === zoom) return
    // Remember which point of the page is in the middle, to keep it there
    const el = bodyRef.current
    if (el && el.scrollWidth > 0 && el.scrollHeight > 0) {
      scrollAnchor.current = {
        cx: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
        cy: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
      }
    }
    setZoom(z)
    onZoomChange(z)
  }
  const zoomIn = () => changeZoom(ZOOM_STEPS.find((s) => s > zoom + 1e-6) ?? zoom)
  const zoomOut = () => changeZoom([...ZOOM_STEPS].reverse().find((s) => s < zoom - 1e-6) ?? zoom)

  // After a zoom, scroll so the same point stays in the middle
  useLayoutEffect(() => {
    const el = bodyRef.current
    const a = scrollAnchor.current
    if (!el || !a) return
    scrollAnchor.current = null
    el.scrollLeft = a.cx * el.scrollWidth - el.clientWidth / 2
    el.scrollTop = a.cy * el.scrollHeight - el.clientHeight / 2
  }, [zoom])

  // Ctrl + mouse wheel zooms (needs a non-passive listener to stop the browser zoom)
  const zoomRef = useRef({ zoomIn, zoomOut })
  useEffect(() => {
    zoomRef.current = { zoomIn, zoomOut }
  })
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (e.deltaY < 0) zoomRef.current.zoomIn()
      else zoomRef.current.zoomOut()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Size of the page on screen
  const page = adjust ? { w: adjust.preview.page_width, h: adjust.preview.page_height } : pageSize
  const fitScale = page && avail.w > 0 && avail.h > 0 ? Math.min(avail.w / page.w, avail.h / page.h) : 0
  const stageStyle: React.CSSProperties | undefined =
    page && fitScale > 0
      ? { width: page.w * fitScale * zoom, height: page.h * fitScale * zoom }
      : undefined
  const hasPage = !!adjust || !!previewImage

  // While maximized: Esc restores, and the page behind doesn't scroll
  useEffect(() => {
    if (!maximized) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMaximized(false)
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [maximized])
  return (
    <div className={`preview-card ${maximized ? 'maximized' : ''}`}>
      {/* Header */}
      <div className="preview-header">
        <div className="preview-title-row">
          <h2 className="preview-title">Preview</h2>
          <span className={`preview-mode-badge ${mode}`}>
            {mode === 'original' ? 'Original' : '✨ Signed'}
          </span>
          {totalPages > 0 && (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              · {totalPages} page{totalPages !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        <div className="preview-actions">
        {canAdjust && !adjusting && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={onStartAdjust}
            disabled={isLoading || adjustBusy}
            id="move-sig-btn"
          >
            <MoveIcon /> Move / resize signature
          </button>
        )}

        {totalPages > 1 && (
          <div className="preview-nav" aria-label="Page navigation">
            <button
              className="btn btn-outline"
              onClick={() => onPageChange(-1)}
              disabled={currentPage <= 0 || adjusting}
              id="prev-page-btn"
              style={{ padding: '6px 10px' }}
              aria-label="Previous page"
            >
              <ChevronLeft />
            </button>
            <span className="preview-page-info" aria-live="polite">
              {currentPage + 1} / {totalPages}
            </span>
            <button
              className="btn btn-outline"
              onClick={() => onPageChange(1)}
              disabled={currentPage >= totalPages - 1 || adjusting}
              id="next-page-btn"
              style={{ padding: '6px 10px' }}
              aria-label="Next page"
            >
              <ChevronRight />
            </button>
          </div>
        )}
        {previewImage && (
          <div className="zoom-controls" role="group" aria-label="Zoom">
            <button
              type="button"
              className="zoom-btn"
              onClick={zoomOut}
              disabled={zoom <= ZOOM_STEPS[0]}
              aria-label="Zoom out"
              title="Zoom out (Ctrl + scroll)"
              id="zoom-out-btn"
            >
              <ZoomOutIcon />
            </button>
            <button
              type="button"
              className="zoom-level"
              onClick={() => changeZoom(1)}
              title="Fit page"
              aria-label={`Zoom ${Math.round(zoom * 100)}%, click to fit page`}
              id="zoom-fit-btn"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="zoom-btn"
              onClick={zoomIn}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              aria-label="Zoom in"
              title="Zoom in (Ctrl + scroll)"
              id="zoom-in-btn"
            >
              <ZoomInIcon />
            </button>
          </div>
        )}

        {previewImage && (
          <button
            type="button"
            className="btn btn-outline btn-icon"
            onClick={() => setMaximized((m) => !m)}
            aria-label={maximized ? 'Exit full screen preview' : 'Maximize preview'}
            title={maximized ? 'Exit full screen (Esc)' : 'Maximize preview'}
            aria-pressed={maximized}
            id="maximize-preview-btn"
          >
            {maximized ? <MinimizeIcon /> : <MaximizeIcon />}
          </button>
        )}
        </div>
      </div>

      {/* Editing bar while moving the signature */}
      {adjusting && (
        <div className="adjust-bar" role="region" aria-label="Move signature">
          <div className="adjust-bar-text">
            <strong>
              Move or resize the signature on page {currentPage + 1}
              <span className="adjust-size">
                {Math.round((adjust.box.w / adjust.preview.sig_width) * 100)}%
              </span>
            </strong>
            <span>
              Drag it to move, drag a corner to resize. Arrow keys move it, + / − resize it. Other
              pages are not affected.
            </span>
          </div>
          <div className="btn-row">
            {pageHasCustomPosition && (
              <button type="button" className="btn btn-outline" onClick={onAdjustReset} disabled={adjustBusy}>
                Reset to default
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={onAdjustCancel} disabled={adjustBusy}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={onAdjustSave} disabled={adjustBusy} id="save-position-btn">
              {adjustBusy ? 'Applying…' : 'Save position'}
            </button>
          </div>
        </div>
      )}

      {/* Body */}
      <div
        className={`preview-body ${hasPage ? 'has-page' : ''}`}
        id="preview-body"
        ref={bodyRef}
      >
        {adjust && sigUrl ? (
          <div className="zoom-stage" style={stageStyle}>
          <SignaturePositioner
            pageImage={adjust.preview.image}
            pageNumber={currentPage}
            pageWidth={adjust.preview.page_width}
            pageHeight={adjust.preview.page_height}
            sigUrl={sigUrl}
            box={adjust.box}
            onChange={onAdjustChange}
            disabled={adjustBusy}
          />
          </div>
        ) : isLoading ? (
          <div className="preview-pdf-spinner">
            <div className="spinner" style={{ width: 36, height: 36, borderWidth: 3 }} />
            <span>Rendering page…</span>
          </div>
        ) : previewImage ? (
          <div className="zoom-stage" style={stageStyle}>
            <img
              src={previewImage}
              alt={`PDF page ${currentPage + 1} preview`}
              className="preview-pdf-img"
              draggable={false}
            />
          </div>
        ) : (
          <div className="preview-empty">
            <div className="preview-empty-icon">
              <DocIcon />
            </div>
            <h3>Your PDF will appear here</h3>
            <p>Upload a PDF in step 1, or drop it anywhere on this area.</p>
          </div>
        )}
      </div>

      {/* Result banner */}
      {signedPdfUrl && mode === 'signed' && !adjusting && bannerClosedFor !== signedPdfUrl && (
        <div className="result-banner" role="status">
          <div className="result-banner-text">
            <span style={{ fontSize: 20 }}>🎉</span>
            <div>
              <h4>Signed PDF is ready!</h4>
              <p>
                Signature applied to all {totalPages} page{totalPages !== 1 ? 's' : ''}
                {customPageCount > 0 &&
                  ` · adjusted on ${customPageCount} page${customPageCount !== 1 ? 's' : ''}`}
                .
              </p>
            </div>
          </div>
          <button
            type="button"
            className="result-banner-close"
            onClick={() => setBannerClosedFor(signedPdfUrl)}
            aria-label="Close this message"
            title="Close"
            id="close-banner-btn"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}
    </div>
  )
}
