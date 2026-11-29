import React, { useEffect, useId, useRef, useState } from 'react'
import type { SavedSignature } from '../types'

interface SignatureSelectProps {
  signatures: SavedSignature[]
  /** Loaded image of each signature, by filename (missing while it is still loading) */
  images: Record<string, string>
  value: string | null // selected filename
  onChange: (sig: SavedSignature) => void
  loading?: boolean
}

const ChevronIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="6 9 12 15 18 9" />
  </svg>
)

const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

/** Custom dropdown: each option shows a small preview of the signature and its name. */
export const SignatureSelect: React.FC<SignatureSelectProps> = ({ signatures, images, value, onChange, loading = false }) => {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  const selected = signatures.find((s) => s.filename === value) ?? null

  // Close when clicking outside
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // Keep the highlighted option scrolled into view
  useEffect(() => {
    if (!open) return
    const el = listRef.current?.children[activeIndex] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  const openList = () => {
    const idx = signatures.findIndex((s) => s.filename === value)
    setActiveIndex(idx >= 0 ? idx : 0)
    setOpen(true)
  }

  const choose = (sig: SavedSignature) => {
    setOpen(false)
    if (sig.filename !== value) onChange(sig)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        openList()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActiveIndex((i) => Math.min(i + 1, signatures.length - 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActiveIndex((i) => Math.max(i - 1, 0))
        break
      case 'Home':
        e.preventDefault()
        setActiveIndex(0)
        break
      case 'End':
        e.preventDefault()
        setActiveIndex(signatures.length - 1)
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (signatures[activeIndex]) choose(signatures[activeIndex])
        break
      case 'Escape':
        e.preventDefault()
        setOpen(false)
        break
      case 'Tab':
        setOpen(false)
        break
    }
  }

  return (
    <div className={`sig-dd ${open ? 'open' : ''}`} ref={rootRef}>
      <button
        type="button"
        id="signature-select"
        className="sig-dd-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
        disabled={loading}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
      >
        {selected ? (
          <>
            <span className="sig-dd-thumb">
              {images[selected.filename] && <img src={images[selected.filename]} alt="" />}
            </span>
            <span className="sig-dd-value">{loading ? 'Loading…' : selected.name}</span>
          </>
        ) : (
          <span className="sig-dd-placeholder">{loading ? 'Loading…' : 'Select a signature…'}</span>
        )}
        <span className="sig-dd-chevron">
          <ChevronIcon />
        </span>
      </button>

      {open && (
        <ul className="sig-dd-menu" role="listbox" id={listId} ref={listRef} aria-label="Saved signatures">
          {signatures.map((sig, i) => {
            const isSelected = sig.filename === value
            return (
              <li
                key={sig.filename}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={isSelected}
                className={`sig-dd-option ${i === activeIndex ? 'active' : ''} ${isSelected ? 'selected' : ''}`}
                onMouseEnter={() => setActiveIndex(i)}
                onMouseDown={(e) => e.preventDefault()} // keep focus on the trigger
                onClick={() => choose(sig)}
              >
                <span className="sig-dd-thumb">
                  {images[sig.filename] && <img src={images[sig.filename]} alt="" />}
                </span>
                <span className="sig-dd-option-name">{sig.name}</span>
                {isSelected && (
                  <span className="sig-dd-check">
                    <CheckIcon />
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
