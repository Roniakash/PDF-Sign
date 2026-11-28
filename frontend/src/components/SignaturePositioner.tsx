import React, { useRef } from 'react'
import type { SigPosition } from '../types'

interface SignaturePositionerProps {
  pageImage: string // page rendered WITHOUT the signature
  pageNumber: number
  pageWidth: number // points
  pageHeight: number // points
  sigUrl: string
  box: SigPosition // signature box in points (top-left origin)
  onChange: (box: SigPosition) => void
  disabled?: boolean
}

const MIN_WIDTH = 15 // points; matches the backend minimum

type Corner = 'nw' | 'ne' | 'sw' | 'se'
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se']

interface DragState {
  kind: 'move' | Corner
  startX: number // screen px
  startY: number
  orig: SigPosition
  scale: number // screen px per point
}

/**
 * Shows one page with a signature the user can drag to move, and resize by
 * its corner handles (proportions stay locked). Arrow keys move it,
 * + / - resize it.
 */
export const SignaturePositioner: React.FC<SignaturePositionerProps> = ({
  pageImage,
  pageNumber,
  pageWidth,
  pageHeight,
  sigUrl,
  box,
  onChange,
  disabled = false,
}) => {
  const frameRef = useRef<HTMLDivElement>(null)
  const sigRef = useRef<HTMLDivElement>(null)
  const drag = useRef<DragState | null>(null)

  const clampMove = (x: number, y: number, w: number, h: number): SigPosition => ({
    x: Math.min(Math.max(x, 0), Math.max(pageWidth - w, 0)),
    y: Math.min(Math.max(y, 0), Math.max(pageHeight - h, 0)),
    w,
    h,
  })

  // Resize keeping proportions, with the opposite corner fixed in place
  const resizeFrom = (corner: Corner, orig: SigPosition, dx: number, dy: number): SigPosition => {
    const ratio = orig.w / orig.h
    const east = corner === 'ne' || corner === 'se'
    const south = corner === 'sw' || corner === 'se'
    const anchorX = east ? orig.x : orig.x + orig.w
    const anchorY = south ? orig.y : orig.y + orig.h

    const fromX = orig.w + (east ? dx : -dx)
    const fromY = (orig.h + (south ? dy : -dy)) * ratio
    const maxW = Math.min(
      east ? pageWidth - anchorX : anchorX,
      (south ? pageHeight - anchorY : anchorY) * ratio,
    )
    const w = Math.min(Math.max(Math.max(fromX, fromY), MIN_WIDTH), Math.max(maxW, MIN_WIDTH))
    const h = w / ratio
    return { x: east ? anchorX : anchorX - w, y: south ? anchorY : anchorY - h, w, h }
  }

  const startDrag = (kind: DragState['kind']) => (e: React.PointerEvent<HTMLElement>) => {
    if (disabled || !frameRef.current) return
    e.preventDefault()
    e.stopPropagation()
    sigRef.current?.setPointerCapture(e.pointerId)
    sigRef.current?.focus()
    drag.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      orig: box,
      scale: frameRef.current.getBoundingClientRect().width / pageWidth,
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.startX) / d.scale
    const dy = (e.clientY - d.startY) / d.scale
    onChange(
      d.kind === 'move'
        ? clampMove(d.orig.x + dx, d.orig.y + dy, d.orig.w, d.orig.h)
        : resizeFrom(d.kind, d.orig, dx, dy),
    )
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    // Apply the release point too, in case the last move event was skipped
    if (e.type === 'pointerup') onPointerMove(e)
    drag.current = null
    if (sigRef.current?.hasPointerCapture(e.pointerId)) sigRef.current.releasePointerCapture(e.pointerId)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const step = e.shiftKey ? 10 : 1
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    if (moves[e.key]) {
      e.preventDefault()
      const [mx, my] = moves[e.key]
      onChange(clampMove(box.x + mx, box.y + my, box.w, box.h))
    } else if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') {
      e.preventDefault()
      const grow = e.key === '+' || e.key === '=' ? step * 2 : -step * 2
      onChange(resizeFrom('se', box, grow, 0))
    }
  }

  const pct = (v: number, of: number) => `${(v / of) * 100}%`

  return (
    <div className="positioner" ref={frameRef}>
      <img
        src={pageImage}
        alt={`PDF page ${pageNumber + 1}`}
        className="preview-pdf-img positioner-page"
        draggable={false}
      />
      <div
        ref={sigRef}
        className={`positioner-sig ${disabled ? 'disabled' : ''}`}
        style={{
          left: pct(box.x, pageWidth),
          top: pct(box.y, pageHeight),
          width: pct(box.w, pageWidth),
          height: pct(box.h, pageHeight),
        }}
        tabIndex={0}
        role="button"
        aria-label="Signature. Drag to move, drag a corner to resize. Arrow keys move it, plus and minus resize it."
        onPointerDown={startDrag('move')}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      >
        <img src={sigUrl} alt="" draggable={false} />
        {!disabled &&
          CORNERS.map((c) => (
            <span
              key={c}
              className={`positioner-handle ${c}`}
              onPointerDown={startDrag(c)}
              aria-hidden="true"
            />
          ))}
      </div>
    </div>
  )
}
