import React, { useEffect, useState } from 'react'
import { apiErrorMessage, convertFromPdf, getFromPdfFormats, type FromPdfTarget } from '../api'
import { FilePicker } from '../components/FilePicker'
import { HowItWorks } from '../components/HowItWorks'
import { ResultPanel } from '../components/ResultPanel'
import { usePdfResult, type ToolPageProps } from '../usePdfResult'
import { baseName, formatBytes } from '../utils'

const PDF_ACCEPT = { 'application/pdf': ['.pdf'] }

interface Format {
  value: FromPdfTarget
  label: string // "PDF to WORD"
  short: string // "Word"
  badge: string // letters on the coloured badge
  color: string
  detail: string
}

const FORMATS: Format[] = [
  { value: 'jpg', label: 'PDF to JPG', short: 'JPG', badge: 'JPG', color: '#E0A100', detail: 'One image per page. Several pages come as a ZIP file.' },
  { value: 'docx', label: 'PDF to Word', short: 'Word', badge: 'W', color: '#2B6CD4', detail: 'An editable .docx with the text, tables and pictures.' },
  { value: 'pptx', label: 'PDF to PowerPoint', short: 'PowerPoint', badge: 'P', color: '#D9541E', detail: 'A .pptx with one slide per page.' },
  { value: 'xlsx', label: 'PDF to Excel', short: 'Excel', badge: 'X', color: '#1E8E4E', detail: 'Tables become rows and columns, one sheet per page.' },
  { value: 'pdfa', label: 'PDF to PDF/A', short: 'PDF/A', badge: '/A', color: '#4A5B7A', detail: 'The archival PDF standard, for long-term storage.' },
]

export const ConvertFromPdfPage: React.FC<ToolPageProps> = ({ backendOnline, notify }) => {
  const [file, setFile] = useState<File | null>(null)
  const [target, setTarget] = useState<FromPdfTarget>('docx')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null) // message the server sent with the result
  const [resultType, setResultType] = useState('') // media type of the result
  // which formats the server can produce (PDF/A needs LibreOffice)
  const [available, setAvailable] = useState<Partial<Record<FromPdfTarget, boolean>>>({})
  const { result, show, clear } = usePdfResult()

  useEffect(() => {
    if (backendOnline !== true) return
    getFromPdfFormats()
      .then((info) => setAvailable(info.targets))
      .catch(() => {
        /* assume everything is available; the server will say otherwise */
      })
  }, [backendOnline, file])

  const reset = () => {
    clear()
    setNote(null)
  }

  const format = FORMATS.find((f) => f.value === target) ?? FORMATS[0]
  const unavailable = available[target] === false

  const handleConvert = async () => {
    if (!file) return
    setBusy(true)
    reset()
    try {
      const { blob, note: serverNote } = await convertFromPdf(file, target)
      // several JPG pages arrive as a ZIP; otherwise the extension follows the format
      const ext = blob.type === 'application/zip' ? 'zip' : target === 'pdfa' ? 'pdf' : target
      const suffix = target === 'pdfa' ? '_pdfa' : ''
      show(blob, `${baseName(file.name)}${suffix}.${ext}`)
      setResultType(blob.type)
      setNote(serverNote)
      notify(`Converted to ${format.short}.`, 'success')
    } catch (err) {
      notify(await apiErrorMessage(err, 'Could not convert the PDF.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tool-grid">
      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">1</div>
          <h2 className="card-title">Add a PDF</h2>
        </div>

        <FilePicker
          id="frompdf-dropzone"
          accept={PDF_ACCEPT}
          compact={!!file}
          label={file ? 'Choose a different PDF' : 'Choose a PDF or drag it here'}
          hint="Only .pdf files are accepted"
          onFiles={([f]) => {
            setFile(f)
            reset()
          }}
          onRejected={() => notify('Please choose a PDF file.', 'error')}
        />

        {file && (
          <div className="file-single">
            <span className="file-ext">pdf</span>
            <span className="file-name" title={file.name}>
              {file.name}
            </span>
            <span className="file-size">{formatBytes(file.size)}</span>
          </div>
        )}

        <fieldset className="level-group" disabled={busy}>
          <legend className="sig-field-label">Convert to</legend>
          <div className="format-grid">
            {FORMATS.map((f) => {
              const off = available[f.value] === false
              return (
                <label
                  key={f.value}
                  className={`format-option ${target === f.value ? 'selected' : ''} ${off ? 'off' : ''}`}
                  style={{ '--format-color': f.color } as React.CSSProperties}
                >
                  <input
                    type="radio"
                    name="frompdf-target"
                    value={f.value}
                    checked={target === f.value}
                    onChange={() => {
                      setTarget(f.value)
                      reset()
                    }}
                  />
                  <span className="format-badge" aria-hidden="true">
                    {f.badge}
                  </span>
                  <span className="format-text">
                    <span className="level-label">{f.label}</span>
                    <span className="level-detail">{off ? 'Needs LibreOffice on the server.' : f.detail}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">2</div>
          <h2 className="card-title">Convert &amp; download</h2>
        </div>

        <HowItWorks
          steps={[
            'Add a PDF.',
            'Choose what to convert it to.',
            'Convert, then download the new file.',
          ]}
        />

        <div className="card-footer">
          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={handleConvert}
            disabled={!file || backendOnline !== true || busy || unavailable}
            aria-busy={busy}
            id="frompdf-btn"
          >
            {busy ? (
              <>
                <span className="spinner spinner-sm" /> Converting…
              </>
            ) : (
              `Convert to ${format.short}`
            )}
          </button>
          {!file && <p className="generate-hint">Add a PDF first.</p>}
          {file && unavailable && (
            <p className="generate-hint">{format.short} conversion needs LibreOffice on the server.</p>
          )}

          {note && result && !busy && (
            <div className="tool-note" role="status">
              {note}
            </div>
          )}

          {result && !busy && (
            <ResultPanel
              title={`${format.short} file is ready`}
              detail={`${result.fileName} · ${formatBytes(result.size)}`}
              url={result.url}
              fileName={result.fileName}
              downloadLabel={`Download ${format.short}`}
              openable={resultType === 'application/pdf' || resultType === 'image/jpeg'}
            />
          )}
        </div>
      </section>
    </div>
  )
}
