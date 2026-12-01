import React, { useCallback, useEffect, useRef, useState } from 'react'
import { apiErrorMessage, reorderPdfPages, streamPageThumbnails } from '../api'
import { FilePicker } from '../components/FilePicker'
import { HowItWorks } from '../components/HowItWorks'
import { PageGrid } from '../components/PageGrid'
import { PageViewer } from '../components/PageViewer'
import { ResultPanel } from '../components/ResultPanel'
import { usePdfResult, type ToolPageProps } from '../usePdfResult'
import { baseName, formatBytes } from '../utils'

const PDF_ACCEPT = { 'application/pdf': ['.pdf'] }

const inOrder = (n: number) => Array.from({ length: n }, (_, i) => i)

export const ReorderPagesPage: React.FC<ToolPageProps> = ({ backendOnline, notify }) => {
  const [file, setFile] = useState<File | null>(null)
  const [order, setOrder] = useState<number[]>([]) // original page numbers in their new order
  const [images, setImages] = useState<(string | null)[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<number | null>(null) // original number of the page shown on the right
  const [fullScreen, setFullScreen] = useState(false)
  const [fileId, setFileId] = useState(0) // a new viewer for every file opened
  const { result, show, clear } = usePdfResult()

  // The open file's session. Opening another file aborts it, so anything still
  // running for the previous file ignores its outcome.
  const session = useRef<AbortController | null>(null)
  useEffect(() => () => session.current?.abort(), [])

  const closeFile = () => {
    session.current?.abort()
    session.current = null
    setFile(null)
    setOrder([])
    setImages([])
    setSelected(null)
    setFullScreen(false)
    setLoading(false)
    setBusy(false)
    clear()
  }

  const openFile = async (next: File) => {
    closeFile()
    const ctrl = new AbortController()
    session.current = ctrl
    setFile(next)
    setFileId((id) => id + 1)
    setLoading(true)
    let total = 0
    let received = 0
    try {
      await streamPageThumbnails(next, ctrl.signal, {
        total: (n) => {
          if (ctrl.signal.aborted) return
          total = n
          setOrder(inOrder(n))
          setSelected(n > 0 ? 0 : null)
        },
        images: (batch) => {
          if (ctrl.signal.aborted) return
          received += batch.length
          setImages((prev) => [...prev, ...batch])
        },
      })
      if (received < total) throw new Error('Stream ended early')
    } catch (err) {
      if (ctrl.signal.aborted) return
      if (total > 0) {
        // The page count is known, so reordering still works without the pictures
        notify('Some page previews could not be loaded. You can still reorder the pages.', 'error')
      } else {
        const message = await apiErrorMessage(err, 'Could not open the PDF.')
        if (ctrl.signal.aborted) return
        closeFile()
        notify(message, 'error')
      }
    } finally {
      if (session.current === ctrl) setLoading(false)
    }
  }

  // Any change to the order makes the previous result out of date
  const move = useCallback(
    (from: number, to: number) => {
      setOrder((prev) => {
        const next = [...prev]
        const [moved] = next.splice(from, 1)
        next.splice(to, 0, moved)
        return next
      })
      clear()
    },
    [clear],
  )

  const zoomPage = useCallback((page: number) => {
    setSelected(page)
    setFullScreen(true)
  }, [])

  const selectedIndex = selected === null ? -1 : order.indexOf(selected)
  const step = (delta: number) => {
    const next = order[selectedIndex + delta]
    if (next !== undefined) setSelected(next)
  }

  const replaceOrder = (next: number[]) => {
    setOrder(next)
    clear()
  }

  const handleSave = async () => {
    const ctrl = session.current
    if (!file || !ctrl) return
    setBusy(true)
    try {
      const blob = await reorderPdfPages(file, order)
      if (ctrl.signal.aborted) return
      show(blob, `${baseName(file.name)}_reordered.pdf`)
      notify('The pages are in their new order.', 'success')
    } catch (err) {
      const message = await apiErrorMessage(err, 'Could not reorder the pages.')
      if (!ctrl.signal.aborted) notify(message, 'error')
    } finally {
      if (!ctrl.signal.aborted) setBusy(false)
    }
  }

  const moved = order.filter((page, i) => page !== i).length
  const pagesLabel = `${order.length} page${order.length !== 1 ? 's' : ''}`
  const canSave = moved > 0 && backendOnline === true && !busy

  let hint: string | null = null
  if (!file) hint = 'Add a PDF to start.'
  else if (order.length === 1) hint = 'This PDF has only one page.'
  else if (order.length > 1 && moved === 0) hint = 'Move at least one page.'

  return (
    <div className="tool-grid reorder-layout">
      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">1</div>
          <h2 className="card-title">Arrange pages</h2>
        </div>

        <FilePicker
          id="reorder-dropzone"
          accept={PDF_ACCEPT}
          compact={!!file}
          label={file ? 'Choose a different PDF' : 'Choose a PDF or drag it here'}
          hint="Only .pdf files are accepted"
          onFiles={([f]) => openFile(f)}
          onRejected={() => notify('Please choose one PDF file.', 'error')}
        />

        {file && (
          <div className="file-single">
            <span className="file-ext">pdf</span>
            <span className="file-name" title={file.name}>
              {file.name}
            </span>
            <span className="file-size">
              {order.length > 0 ? `${pagesLabel} · ` : loading ? 'opening… · ' : ''}
              {formatBytes(file.size)}
            </span>
          </div>
        )}

        {order.length > 0 && (
          <>
            <div className="file-list-footer">
              <span>{moved === 0 ? 'Original order' : `${moved} of ${pagesLabel} in a new place`}</span>
              <span className="page-grid-actions">
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => replaceOrder([...order].reverse())}
                  disabled={busy || order.length < 2}
                >
                  Reverse order
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => replaceOrder(inOrder(order.length))}
                  disabled={busy || moved === 0}
                >
                  Reset
                </button>
              </span>
            </div>
            <PageGrid order={order} images={images} loading={loading} disabled={busy} onMove={move} selected={selected} onSelect={setSelected} onZoom={zoomPage} />
          </>
        )}
      </section>

      <div className={`reorder-side ${selectedIndex >= 0 ? 'has-viewer' : ''}`}>
        {file && selected !== null && selectedIndex >= 0 && (
          <PageViewer
            key={fileId}
            file={file}
            page={selected}
            index={selectedIndex}
            total={order.length}
            thumb={images[selected]}
            fullScreen={fullScreen}
            onFullScreen={setFullScreen}
            onStep={step}
          />
        )}
        <section className="card">
          <div className="card-header">
            <div className="card-step-badge">2</div>
            <h2 className="card-title">Save &amp; download</h2>
          </div>

          {/* Once a PDF is open, the space is for the page */}
          {selectedIndex < 0 && (
            <HowItWorks
              steps={[
                'Add a PDF to see all its pages. Click one to view it here, and zoom in to read it.',
                'Drag pages into place, use the arrows, or type a page’s new position.',
                'Save the new order, then download the PDF.',
              ]}
            />
          )}

          <div className="card-footer">
            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={handleSave}
              disabled={!canSave}
              aria-busy={busy}
              id="reorder-btn"
            >
              {busy ? (
                <>
                  <span className="spinner spinner-sm" /> Saving…
                </>
              ) : (
                'Save new order'
              )}
            </button>
            {hint && <p className="generate-hint">{hint}</p>}

            {result && !busy && (
              <ResultPanel
                title="Reordered PDF is ready"
                detail={`${pagesLabel} · ${formatBytes(result.size)}`}
                url={result.url}
                fileName={result.fileName}
                downloadLabel="Download reordered PDF"
              />
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
