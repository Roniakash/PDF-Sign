import React, { useEffect, useRef, useState } from 'react'
import { apiErrorMessage, getPdfPageCounts, mergePdfs } from '../api'
import { FileList } from '../components/FileList'
import { FilePicker } from '../components/FilePicker'
import { HowItWorks } from '../components/HowItWorks'
import { ResultPanel } from '../components/ResultPanel'
import { usePdfResult, type ToolPageProps } from '../usePdfResult'
import { formatBytes } from '../utils'

const PDF_ACCEPT = { 'application/pdf': ['.pdf'] }

export const MergePdfsPage: React.FC<ToolPageProps> = ({ backendOnline, notify }) => {
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  // Page count per file: a number, or null if it couldn't be read. Missing = still counting.
  const [pageCounts, setPageCounts] = useState<Map<File, number | null>>(new Map())
  const { result, show, clear } = usePdfResult()

  // Any change to the list makes the previous result out of date
  const update = (next: File[]) => {
    setFiles(next)
    clear()
  }

  // Count pages for every listed file that has no count yet. A failed request is
  // not remembered, so those files are tried again the next time the list changes.
  const countingNow = useRef(new Set<File>())
  const [countTick, setCountTick] = useState(0) // bumps when a counting request ends
  useEffect(() => {
    if (backendOnline !== true) return
    const missing = files.filter((f) => !pageCounts.has(f) && !countingNow.current.has(f))
    if (missing.length === 0) return
    missing.forEach((f) => countingNow.current.add(f))
    getPdfPageCounts(missing)
      .then((counts) =>
        setPageCounts((prev) => {
          const next = new Map(prev)
          missing.forEach((f, i) => next.set(f, counts[i] ?? null))
          return next
        }),
      )
      .catch(() => {
        /* left uncounted; retried on the next list change */
      })
      .finally(() => {
        missing.forEach((f) => countingNow.current.delete(f))
        setCountTick((t) => t + 1)
      })
    // pageCounts is read but deliberately not a dependency: a failed request must not retry in a loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, backendOnline])

  const reorder = (from: number, to: number) => {
    const next = [...files]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    update(next)
  }

  const handleMerge = async () => {
    setBusy(true)
    try {
      const blob = await mergePdfs(files)
      show(blob, 'merged.pdf')
      notify(`Merged ${files.length} PDFs into one.`, 'success')
    } catch (err) {
      notify(await apiErrorMessage(err, 'Could not merge the PDFs.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const totalSize = files.reduce((sum, f) => sum + f.size, 0)

  void countTick // re-render when a counting request finishes
  const pagesLabel = (f: File) => {
    const n = pageCounts.get(f)
    if (n === undefined) return countingNow.current.has(f) ? 'counting…' : 'pages unknown'
    if (n === null) return 'unreadable'
    return `${n} page${n !== 1 ? 's' : ''}`
  }
  const counting = files.some((f) => countingNow.current.has(f))
  // Total of the pages that could be counted
  const totalPages = files.reduce((sum, f) => sum + (pageCounts.get(f) ?? 0), 0)
  const totalPagesLabel = counting ? 'counting pages…' : `${totalPages} page${totalPages !== 1 ? 's' : ''}`
  const canMerge = files.length >= 2 && backendOnline === true && !busy

  return (
    <div className="tool-grid">
      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">1</div>
          <h2 className="card-title">Add PDFs</h2>
        </div>

        <FilePicker
          id="merge-dropzone"
          accept={PDF_ACCEPT}
          multiple
          compact={files.length > 0}
          label={files.length ? 'Add more PDFs' : 'Choose PDFs or drag them here'}
          hint="Only .pdf files. They are joined in the order listed."
          onFiles={(added) => update([...files, ...added])}
          onRejected={(names) => notify(`Not a PDF: ${names.join(', ')}`, 'error')}
        />

        {files.length > 0 && (
          <>
            <FileList
              files={files}
              onReorder={reorder}
              onRemove={(i) => update(files.filter((_, n) => n !== i))}
              disabled={busy}
              detail={pagesLabel}
            />
            <div className="file-list-footer">
              <span>
                {files.length} file{files.length !== 1 ? 's' : ''} · {totalPagesLabel} · {formatBytes(totalSize)}
              </span>
              <button type="button" className="link-btn" onClick={() => update([])} disabled={busy}>
                Remove all
              </button>
            </div>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">2</div>
          <h2 className="card-title">Merge &amp; download</h2>
        </div>

        <HowItWorks
          steps={[
            'Add two or more PDFs.',
            'Drag the files into the order you want. They are joined top to bottom.',
            'Merge, then download one PDF.',
          ]}
        />

        {files.length > 0 && (
          <dl className="tool-summary">
            <div>
              <dt>Files</dt>
              <dd>{files.length}</dd>
            </div>
            <div>
              <dt>Total pages</dt>
              <dd>{counting ? '…' : totalPages}</dd>
            </div>
            <div>
              <dt>Total size</dt>
              <dd>{formatBytes(totalSize)}</dd>
            </div>
          </dl>
        )}

        <div className="card-footer">
          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={handleMerge}
            disabled={!canMerge}
            aria-busy={busy}
            id="merge-btn"
          >
            {busy ? (
              <>
                <span className="spinner spinner-sm" /> Merging…
              </>
            ) : (
              `Merge ${files.length >= 2 ? `${files.length} PDFs` : 'PDFs'}`
            )}
          </button>
          {files.length < 2 && <p className="generate-hint">Add at least two PDFs.</p>}

          {result && !busy && (
            <ResultPanel
              title="Merged PDF is ready"
              detail={`${files.length} files joined · ${totalPagesLabel} · ${formatBytes(result.size)}`}
              url={result.url}
              fileName={result.fileName}
              downloadLabel="Download merged PDF"
            />
          )}
        </div>
      </section>
    </div>
  )
}
