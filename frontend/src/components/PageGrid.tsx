import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ZoomIcon } from './ZoomIcon'

interface PageGridProps {
  /** Zero-based original page numbers, in their current order */
  order: number[]
  /** Picture per original page; null = could not be drawn, missing = not drawn yet */
  images: (string | null)[]
  loading: boolean
  disabled?: boolean
  /** Move the page at index `from` to index `to` */
  onMove: (from: number, to: number) => void
  selected: number | null // original page number
  onSelect: (page: number) => void
  onZoom: (page: number) => void // open the page full screen
}

interface PageCardProps {
  page: number
  index: number
  total: number
  image: string | null | undefined
  loading: boolean
  disabled: boolean
  dragging: boolean
  onMove: (from: number, to: number) => void
  onDragStart: (page: number, e: React.PointerEvent) => void
  selected: boolean
  onSelect: (page: number) => void
  onZoom: (page: number) => void
}

const Chevron = ({ left }: { left: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points={left ? '15 18 9 12 15 6' : '9 6 15 12 9 18'} />
  </svg>
)

// Memoised: a drag changes the order often, and only the cards that shift need to render
const PageCard = memo<PageCardProps>(({ page, index, total, image, loading, disabled, dragging, onMove, onDragStart, selected, onSelect, onZoom }) => {
  const [draft, setDraft] = useState<string | null>(null) // position being typed
  const canDrag = total > 1 && !disabled

  const commit = () => {
    const n = Number(draft)
    if (draft !== null && draft.trim() !== '' && Number.isInteger(n)) {
      const to = Math.min(Math.max(n, 1), total) - 1
      if (to !== index) onMove(index, to)
    }
    setDraft(null)
  }

  return (
    <li
      className={`page-card ${canDrag ? 'draggable' : ''} ${dragging ? 'dragging' : ''} ${selected ? 'selected' : ''}`}
      data-page={page}
      aria-current={selected || undefined}
      onClick={() => onSelect(page)}
      onFocus={() => onSelect(page)}
      onPointerDown={canDrag ? (e) => onDragStart(page, e) : undefined}
    >
      <div className="page-thumb">
        {image ? (
          <img src={image} alt={`Page ${page + 1}`} draggable={false} />
        ) : image === undefined && loading ? (
          <span className="page-thumb-wait">Loading…</span>
        ) : (
          'No preview'
        )}
        <button
          type="button"
          className="page-zoom"
          onClick={() => onZoom(page)}
          aria-label={`Zoom page ${page + 1}`}
          title="Zoom this page"
        >
          <ZoomIcon sign="+" />
        </button>
        {canDrag && (
          <span className="page-grip" title="Drag to reorder">
            <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
              {[3, 8, 13].map((y) => [3, 9].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
            </svg>
          </span>
        )}
      </div>
      <div className="page-controls">
        <button
          type="button"
          className="file-btn"
          onClick={() => onMove(index, index - 1)}
          disabled={disabled || index === 0}
          aria-label={`Move page ${page + 1} earlier`}
          title="Move earlier"
        >
          <Chevron left />
        </button>
        <input
          className="page-position"
          inputMode="numeric"
          aria-label={`Position of page ${page + 1}`}
          title="Type a position and press Enter"
          value={draft ?? String(index + 1)}
          disabled={disabled || total < 2}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') setDraft(null)
          }}
        />
        <button
          type="button"
          className="file-btn"
          onClick={() => onMove(index, index + 1)}
          disabled={disabled || index === total - 1}
          aria-label={`Move page ${page + 1} later`}
          title="Move later"
        >
          <Chevron left={false} />
        </button>
      </div>
      <span className={`page-original ${page !== index ? 'moved' : ''}`}>
        {page !== index ? `Was page ${page + 1}` : `Page ${page + 1}`}
      </span>
    </li>
  )
})

const EDGE = 90 // px from the top/bottom of the window where a drag scrolls the page
const HEADER = 80 // px, the sticky header covering the top of the window
const MAX_SCROLL = 18 // px per frame

/**
 * Page thumbnails in order. Drag a page to move it (mouse: anywhere on the card,
 * touch: the grip). The arrows and the position box do the same from the keyboard.
 */
export const PageGrid: React.FC<PageGridProps> = ({ order, images, loading, disabled = false, onMove, selected, onSelect, onZoom }) => {
  const gridRef = useRef<HTMLOListElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)

  // Latest props for the listeners used during a drag
  const latest = useRef({ order, onMove, onSelect })
  useLayoutEffect(() => {
    latest.current = { order, onMove, onSelect }
  })

  const stopDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => stopDrag.current?.(), []) // clean up if unmounted mid-drag

  // Moving a card in the document drops keyboard focus, so it is put back afterwards
  const refocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const el = refocus.current
    refocus.current = null
    if (!el) return
    // An arrow that has just reached the end is disabled: use the card's position box instead
    const target = el.matches(':disabled') ? el.closest('.page-card')?.querySelector<HTMLElement>('.page-position') : el
    if (target && document.activeElement !== target) target.focus()
  }, [order])

  const handleMove = useCallback((from: number, to: number) => {
    const active = document.activeElement
    refocus.current = active instanceof HTMLElement && gridRef.current?.contains(active) ? active : null
    latest.current.onMove(from, to)
  }, [])

  const startDrag = useCallback((page: number, e: React.PointerEvent) => {
    const target = e.target as HTMLElement
    if (!e.isPrimary || stopDrag.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (target.closest('button, input')) return // the card's controls keep working
    if (e.pointerType !== 'mouse' && !target.closest('.page-grip')) return
    e.preventDefault()
    // Finish a position being typed, so it isn't applied in the middle of the drag
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setDragging(page)
    latest.current.onSelect(page)

    const pointerId = e.pointerId
    let x = e.clientX
    let y = e.clientY
    let frame = 0
    let hasMoved = false

    const place = () => {
      const card = document.elementFromPoint(x, y)?.closest<HTMLElement>('.page-card')
      if (!card || !gridRef.current?.contains(card)) return
      const { order: current, onMove: move } = latest.current
      const from = current.indexOf(page)
      const to = current.indexOf(Number(card.dataset.page))
      if (from >= 0 && to >= 0 && from !== to) move(from, to)
    }
    // Once per frame: scroll near the window's edges, then move to the card under the pointer
    const tick = () => {
      if (hasMoved) {
        const up = Math.max(HEADER + EDGE - y, 0)
        const down = Math.max(y - (window.innerHeight - EDGE), 0)
        const speed = Math.min((down || up) / EDGE, 1) * MAX_SCROLL
        if (speed) window.scrollBy({ top: down ? speed : -speed, behavior: 'instant' })
        place()
      }
      frame = requestAnimationFrame(tick)
    }
    const track = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      hasMoved = true
      x = ev.clientX
      y = ev.clientY
    }
    const cleanUp = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stopDrag.current = null
      setDragging(null)
    }
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      if (ev.type === 'pointerup' && hasMoved) {
        track(ev)
        place() // the release point counts even if no frame ran since
      }
      cleanUp()
    }
    window.addEventListener('pointermove', track)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    stopDrag.current = cleanUp
    frame = requestAnimationFrame(tick)
  }, [])

  return (
    <ol ref={gridRef} className={`page-grid ${dragging !== null ? 'is-dragging' : ''}`} aria-label="Pages, in order. Drag a page to reorder.">
      {order.map((page, i) => (
        <PageCard
          key={page}
          page={page}
          index={i}
          total={order.length}
          image={images[page]}
          loading={loading}
          disabled={disabled}
          dragging={dragging === page}
          onMove={handleMove}
          onDragStart={startDrag}
          selected={selected === page}
          onSelect={onSelect}
          onZoom={onZoom}
        />
      ))}
    </ol>
  )
}
