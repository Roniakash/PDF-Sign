import React, { useState } from 'react'
import { apiErrorMessage, compressPdf, compressPdfToSize, type CompressLevel } from '../api'
import { FilePicker } from '../components/FilePicker'
import { HowItWorks } from '../components/HowItWorks'
import { ResultPanel } from '../components/ResultPanel'
import { usePdfResult, type ToolPageProps } from '../usePdfResult'
import { baseName, formatBytes, percentSaved } from '../utils'

const PDF_ACCEPT = { 'application/pdf': ['.pdf'] }

type Mode = CompressLevel | 'custom'
type Unit = 'KB' | 'MB'
const UNIT_BYTES: Record<Unit, number> = { KB: 1024, MB: 1024 * 1024 }

const LEVELS: { value: CompressLevel; label: string; detail: string }[] = [
  { value: 'low', label: 'Light', detail: 'No visible change. Cleans up the file only.' },
  { value: 'medium', label: 'Balanced', detail: 'Good quality. Images reduced to 150 DPI.' },
  { value: 'high', label: 'Strong', detail: 'Smallest file. Images reduced to 96 DPI, lower quality.' },
]

export const CompressPdfPage: React.FC<ToolPageProps> = ({ backendOnline, notify }) => {
  const [file, setFile] = useState<File | null>(null)
  const [mode, setMode] = useState<Mode>('medium')
  // Custom target size, as typed
  const [sizeText, setSizeText] = useState('')
  const [unit, setUnit] = useState<Unit>('MB')
  const [busy, setBusy] = useState(false)
  // true when the last run could not make the file any smaller
  const [noGain, setNoGain] = useState(false)
  // the target (bytes) the shown result was made for, when it was a custom-size run
  const [resultTarget, setResultTarget] = useState<number | null>(null)
  const { result, show, clear } = usePdfResult()

  const reset = () => {
    clear()
    setNoGain(false)
    setResultTarget(null)
  }

  // Custom size → bytes (null while empty or not a positive number)
  const sizeNumber = Number(sizeText)
  const targetBytes =
    sizeText.trim() !== '' && Number.isFinite(sizeNumber) && sizeNumber > 0
      ? Math.floor(sizeNumber * UNIT_BYTES[unit])
      : null
  const targetTooBig = mode === 'custom' && !!file && targetBytes !== null && targetBytes >= file.size
  const customReady = targetBytes !== null && !targetTooBig

  const handleCompress = async () => {
    if (!file) return
    if (mode === 'custom' && targetBytes === null) return
    setBusy(true)
    reset()
    try {
      const target = mode === 'custom' ? targetBytes : null
      const blob = target !== null ? await compressPdfToSize(file, target) : await compressPdf(file, mode as CompressLevel)
      if (blob.size >= file.size) {
        setNoGain(true)
        notify('This PDF could not be made smaller.', 'info')
      } else {
        show(blob, `${baseName(file.name)}_compressed.pdf`)
        setResultTarget(target)
        if (target !== null && blob.size > target) {
          notify(`Could not reach ${formatBytes(target)}. Smallest possible is ${formatBytes(blob.size)}.`, 'info')
        } else {
          notify('PDF compressed.', 'success')
        }
      }
    } catch (err) {
      notify(await apiErrorMessage(err, 'Could not compress the PDF.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const saved = file && result ? percentSaved(file.size, result.size) : ''
  // Size after compression: the new size, the unchanged size if nothing was gained, or not known yet
  const newSize = result ? result.size : noGain && file ? file.size : null
  const missedTarget = result && resultTarget !== null && result.size > resultTarget

  return (
    <div className="tool-grid">
      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">1</div>
          <h2 className="card-title">Add a PDF</h2>
        </div>

        <FilePicker
          id="compress-dropzone"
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
          <legend className="sig-field-label">Compression level</legend>
          {LEVELS.map((l) => (
            <label key={l.value} className={`level-option ${mode === l.value ? 'selected' : ''}`}>
              <input
                type="radio"
                name="compress-level"
                value={l.value}
                checked={mode === l.value}
                onChange={() => {
                  setMode(l.value)
                  reset()
                }}
              />
              <span>
                <span className="level-label">{l.label}</span>
                <span className="level-detail">{l.detail}</span>
              </span>
            </label>
          ))}

          {/* Custom target size */}
          <div className={`level-option ${mode === 'custom' ? 'selected' : ''}`}>
            <input
              type="radio"
              name="compress-level"
              id="compress-level-custom"
              value="custom"
              checked={mode === 'custom'}
              onChange={() => {
                setMode('custom')
                reset()
              }}
            />
            <div className="level-custom">
              <label htmlFor="compress-level-custom">
                <span className="level-label">Custom size</span>
                <span className="level-detail">
                  Enter the size you need. The best quality that fits is used.
                </span>
              </label>
              <div className="size-input-row">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  className={`sig-name-input size-input ${targetTooBig ? 'invalid' : ''}`}
                  placeholder="e.g. 2"
                  aria-label="Target size"
                  aria-describedby={targetTooBig ? 'size-input-error' : undefined}
                  value={sizeText}
                  id="compress-size-input"
                  onFocus={() => {
                    if (mode !== 'custom') {
                      setMode('custom')
                      reset()
                    }
                  }}
                  onChange={(e) => {
                    setSizeText(e.target.value)
                    reset()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && file && customReady && backendOnline === true) handleCompress()
                  }}
                />
                <select
                  className="sig-name-input size-unit"
                  aria-label="Size unit"
                  value={unit}
                  id="compress-size-unit"
                  onChange={(e) => {
                    setUnit(e.target.value as Unit)
                    if (mode !== 'custom') setMode('custom')
                    reset()
                  }}
                >
                  <option value="KB">KB</option>
                  <option value="MB">MB</option>
                </select>
                {file && <span className="size-input-hint">Now {formatBytes(file.size)}</span>}
              </div>
              {targetTooBig && file && (
                <p className="sig-field-error" id="size-input-error">
                  This PDF is already {formatBytes(file.size)}. Enter a smaller size.
                </p>
              )}
            </div>
          </div>
        </fieldset>
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-step-badge">2</div>
          <h2 className="card-title">Compress &amp; download</h2>
        </div>

        <HowItWorks
          steps={[
            'Add a PDF.',
            'Pick a level, or enter the size you need.',
            'Compress, then download. Text stays sharp; only images are reduced.',
          ]}
        />

        {file && (
          <dl className="tool-summary" aria-live="polite">
            <div>
              <dt>Original size</dt>
              <dd>{formatBytes(file.size)}</dd>
            </div>
            <div className={result ? 'highlight' : ''}>
              <dt>New size</dt>
              <dd>{busy ? '…' : newSize !== null ? formatBytes(newSize) : '—'}</dd>
            </div>
            <div className={result ? 'highlight' : ''}>
              <dt>Saved</dt>
              <dd>
                {busy
                  ? '…'
                  : result
                    ? `${formatBytes(file.size - result.size)} (${saved})`
                    : noGain
                      ? '0%'
                      : '—'}
              </dd>
            </div>
          </dl>
        )}

        <div className="card-footer">
          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={handleCompress}
            disabled={!file || backendOnline !== true || busy || (mode === 'custom' && !customReady)}
            aria-busy={busy}
            id="compress-btn"
          >
            {busy ? (
              <>
                <span className="spinner spinner-sm" /> Compressing…
              </>
            ) : mode === 'custom' && customReady && targetBytes !== null ? (
              `Compress to ${formatBytes(targetBytes)}`
            ) : (
              'Compress PDF'
            )}
          </button>
          {!file && <p className="generate-hint">Add a PDF first.</p>}
          {file && mode === 'custom' && targetBytes === null && (
            <p className="generate-hint">Enter the size you need.</p>
          )}

          {noGain && !busy && (
            <div className="tool-note" role="status">
              This PDF is already as small as it can be made
              {mode === 'custom' ? '.' : ' at this level.'}
              {(mode === 'low' || mode === 'medium') && ' Try a stronger level.'}
            </div>
          )}

          {missedTarget && !busy && resultTarget !== null && result && (
            <div className="tool-note" role="status">
              Could not reach {formatBytes(resultTarget)}. The smallest this PDF can be made is{' '}
              <strong>{formatBytes(result.size)}</strong>, which you can download below.
            </div>
          )}

          {file && result && !busy && (
            <ResultPanel
              title={`${saved} smaller`}
              detail={
                <>
                  {formatBytes(file.size)} → <strong>{formatBytes(result.size)}</strong>
                  {resultTarget !== null && !missedTarget && ` (target ${formatBytes(resultTarget)})`}
                </>
              }
              url={result.url}
              fileName={result.fileName}
              downloadLabel="Download compressed PDF"
            />
          )}
        </div>
      </section>
    </div>
  )
}
