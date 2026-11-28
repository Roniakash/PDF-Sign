import React, { useEffect, useRef, useState } from 'react'
import { extOf, formatBytes } from '../utils'

interface FileListProps {
  files: File[]
  /** Move the file at index `from` to index `to` */
  onReorder: (from: number, to: number) => void
  onRemove: (index: number) => void
  disabled?: boolean
  /** Extra text shown before the size, e.g. "12 pages" */
  detail?: (file: File) => string | undefined
}

const Arrow = ({ up }: { up: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points={up ? '18 15 12 9 6 15' : '6 9 12 15 18 9'} />
  </svg>
)

const Cross = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
)

const Grip = () => (
  <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
    <circle cx="3" cy="3" r="1.4" />
    <circle cx="9" cy="3" r="1.4" />
    <circle cx="3" cy="8" r="1.4" />
    <circle cx="9" cy="8" r="1.4" />
    <circle cx="3" cy="13" r="1.4" />
    <circle cx="9" cy="13" r="1.4" />
  </svg>
)

// A stable React key per File object, so a row keeps its DOM node while it is moved
const fileIds = new WeakMap<File, number>()
let nextFileId = 1
const idOf = (file: File) => {
  let id = fileIds.get(file)
  if (!id) {
    id = nextFileId++
    fileIds.set(file, id)
  }
  return id
}

/**
 * Ordered list of chosen files. Drag a row to change its position (mouse or
 * touch); the arrow buttons do the same from the keyboard.
 */
export const FileList: React.FC<FileListProps> = ({ files, onReorder, onRemove, disabled = false, detail }) => {
  const listRef = useRef<HTMLOListElement>(null)
  const [dragging, setDragging] = useState<File | null>(null)

  // Latest props for the window listeners used during a drag
  const latest = useRef({ files, onReorder })
  useEffect(() => {
    latest.current = { files, onReorder }
  })

  const stopDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => stopDrag.current?.(), []) // clean up if unmounted mid-drag

  const startDrag = (file: File) => (e: React.PointerEvent<HTMLLIElement>) => {
    if (disabled || files.length < 2) return
    if (e.button !== 0 && e.pointerType === 'mouse') return
    if ((e.target as HTMLElement).closest('button')) return // the row's buttons keep working
    e.preventDefault()
    setDragging(file)

    const onMove = (ev: PointerEvent) => {
      const list = listRef.current
      if (!list) return
      const { files: current, onReorder: reorder } = latest.current
      const from = current.indexOf(file)
      if (from < 0) return
      // The row under the pointer becomes the dragged file's new position
      const rows = Array.from(list.children) as HTMLElement[]
      let to = from
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i].getBoundingClientRect()
        if (ev.clientY >= r.top && ev.clientY <= r.bottom) {
          to = i
          break
        }
      }
      if (rows.length) {
        if (ev.clientY < rows[0].getBoundingClientRect().top) to = 0
        if (ev.clientY > rows[rows.length - 1].getBoundingClientRect().bottom) to = rows.length - 1
      }
      if (to !== from) reorder(from, to)
    }
    const stop = (ev: PointerEvent) => {
      // Apply the release point too, in case the last move event was skipped
      if (ev.type === 'pointerup') onMove(ev)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      stopDrag.current = null
      setDragging(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    stopDrag.current = () => stop(new PointerEvent('pointercancel'))
  }

  return (
    <ol
      className={`file-list ${dragging ? 'is-dragging' : ''}`}
      aria-label="Chosen files, in order. Drag a row to reorder."
      ref={listRef}
    >
      {files.map((file, i) => (
        <li
          key={idOf(file)}
          className={`file-row ${files.length > 1 && !disabled ? 'draggable' : ''} ${dragging === file ? 'dragging' : ''}`}
          onPointerDown={startDrag(file)}
        >
          {files.length > 1 && (
            <span className="file-grip" title="Drag to reorder">
              <Grip />
            </span>
          )}
          <span className="file-order">{i + 1}</span>
          <span className="file-ext">{extOf(file.name) || 'file'}</span>
          <span className="file-name" title={file.name}>
            {file.name}
          </span>
          <span className="file-size">
            {detail?.(file) ? `${detail(file)} · ` : ''}
            {formatBytes(file.size)}
          </span>
          <span className="file-actions">
            <button
              type="button"
              className="file-btn"
              onClick={() => onReorder(i, i - 1)}
              disabled={disabled || i === 0}
              aria-label={`Move ${file.name} up`}
              title="Move up"
            >
              <Arrow up />
            </button>
            <button
              type="button"
              className="file-btn"
              onClick={() => onReorder(i, i + 1)}
              disabled={disabled || i === files.length - 1}
              aria-label={`Move ${file.name} down`}
              title="Move down"
            >
              <Arrow up={false} />
            </button>
            <button
              type="button"
              className="file-btn danger"
              onClick={() => onRemove(i)}
              disabled={disabled}
              aria-label={`Remove ${file.name}`}
              title="Remove"
            >
              <Cross />
            </button>
          </span>
        </li>
      ))}
    </ol>
  )
}
