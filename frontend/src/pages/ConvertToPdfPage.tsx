import React, { useEffect, useState } from 'react'
import { apiErrorMessage, convertToPdf, getConvertFormats } from '../api'
import { FileList } from '../components/FileList'
import { FilePicker } from '../components/FilePicker'
import { HowItWorks } from '../components/HowItWorks'
import { ResultPanel } from '../components/ResultPanel'
import { usePdfResult, type ToolPageProps } from '../usePdfResult'
import { baseName, extOf, formatBytes } from '../utils'

// Shown until the server reports its own list
const DEFAULT_EXTS = [
  'png', 'jpg', 'jpeg', 'bmp', 'gif', 'tif', 'tiff',
  'txt', 'html', 'htm', 'svg',
  'docx', 'xlsx', 'pptx', 'doc', 'xls', 'ppt', 'odt', 'ods', 'odp', 'rtf', 'csv',
  'pdf',
]
const OFFICE_EXTS = new Set(['docx', 'xlsx', 'pptx', 'doc', 'xls', 'ppt', 'odt', 'ods', 'odp', 'rtf', 'csv'])

export const ConvertToPdfPage: React.FC<ToolPageProps> = ({ backendOnline, notify }) => {
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [exts, setExts] = useState<string[]>(DEFAULT_EXTS)
  const [officeConverter, setOfficeConverter] = useState<'libreoffice' | 'basic' | null>(null)
  const { result, show, clear } = usePdfResult()

  // Ask the server what it can convert. Asked again whenever the file list changes,
  // so the LibreOffice note goes away as soon as LibreOffice is installed on the server.
  useEffect(() => {
    if (backendOnline !== true) return
    getConvertFormats()
      .then((info) => {
        setExts(info.extensions)
        setOfficeConverter(info.office_converter)
      })
      .catch(() => {
        /* keep what we have */
      })
  }, [backendOnline, files.length])

  const update = (next: File[]) => {
    setFiles(next)
    clear()
  }

  // Validate by extension ourselves: browsers report unreliable MIME types for office files
  const addFiles = (added: File[]) => {
    const ok = added.filter((f) => exts.includes(extOf(f.name)))
    const bad = added.filter((f) => !exts.includes(extOf(f.name)))
    if (bad.length) notify(`Not supported: ${bad.map((f) => f.name).join(', ')}`, 'error')
    if (ok.length) update([...files, ...ok])
  }

  const reorder = (from: number, to: number) => {
    const next = [...files]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    update(next)
  }

  const handleConvert = async () => {
    setBusy(true)
    try {
      const blob = await convertToPdf(files)
      show(blob, files.length === 1 ? `${baseName(files[0].name)}.pdf` : 'converted.pdf')
      notify('Converted to PDF.', 'success')
    } catch (err) {
      notify(await apiErrorMessage(err, 'Could not convert the files.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const hasOffice = files.some((f) => OFFICE_EXTS.has(extOf(f.name)))

  return (
    <div className="tool-grid">
      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">1</div>
          <h2 className="card-title">Add files</h2>
        </div>

        <FilePicker
          id="convert-dropzone"
          multiple
          compact={files.length > 0}
          label={files.length ? 'Add more files' : 'Choose files or drag them here'}
          hint="Images (PNG, JPG, GIF, BMP, TIFF), Word, Excel, PowerPoint, text and HTML"
          onFiles={addFiles}
        />

        {files.length > 0 && (
          <>
            <FileList
              files={files}
              onReorder={reorder}
              onRemove={(i) => update(files.filter((_, n) => n !== i))}
              disabled={busy}
            />
            <div className="file-list-footer">
              <span>
                {files.length} file{files.length !== 1 ? 's' : ''} ·{' '}
                {formatBytes(files.reduce((sum, f) => sum + f.size, 0))}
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
          <h2 className="card-title">Convert &amp; download</h2>
        </div>

        <HowItWorks
          steps={[
            'Add images, Word, Excel, PowerPoint, text or HTML files.',
            'Drag the files into the order you want.',
            'Convert, then download one PDF. Each image gets its own page.',
          ]}
        />

        {hasOffice && officeConverter === 'basic' && (
          <div className="tool-note" role="note">
            LibreOffice is not installed on this server, so Word, Excel and PowerPoint files are
            converted with a simplified layout, and older formats (.doc, .xls, .ppt) cannot be
            converted.
          </div>
        )}

        <div className="card-footer">
          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={handleConvert}
            disabled={files.length === 0 || backendOnline !== true || busy}
            aria-busy={busy}
            id="convert-btn"
          >
            {busy ? (
              <>
                <span className="spinner spinner-sm" /> Converting…
              </>
            ) : (
              'Convert to PDF'
            )}
          </button>
          {files.length === 0 && <p className="generate-hint">Add at least one file.</p>}

          {result && !busy && (
            <ResultPanel
              title="PDF is ready"
              detail={`${files.length} file${files.length !== 1 ? 's' : ''} converted · ${formatBytes(result.size)}`}
              url={result.url}
              fileName={result.fileName}
              downloadLabel="Download PDF"
            />
          )}
        </div>
      </section>
    </div>
  )
}
