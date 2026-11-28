import React, { useCallback, useEffect, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { getSignatureBlob, listSignatures, saveSignature, signatureImageUrl } from '../api'
import type { SavedSignature, ToastType } from '../types'
import { SignatureSelect } from './SignatureSelect'

interface SignaturePadProps {
  onSignatureReady: (blob: Blob | null) => void
  onNotify: (message: string, type?: ToastType) => void
}

type Mode = 'saved' | 'new'

// Same rule the backend enforces
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,49}$/

const ImageIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <polyline points="21 15 16 10 5 21" />
  </svg>
)

const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const errorMessage = (err: unknown, fallback: string): string => {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === 'string' ? detail : fallback
}

export const SignaturePad: React.FC<SignaturePadProps> = ({ onSignatureReady, onNotify }) => {
  const [mode, setMode] = useState<Mode>('saved')

  // Saved signatures
  const [saved, setSaved] = useState<SavedSignature[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [selected, setSelected] = useState<string | null>(null) // filename
  const [selecting, setSelecting] = useState<string | null>(null)

  // New signature form
  const [newFile, setNewFile] = useState<File | null>(null)
  const [newPreview, setNewPreview] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const refreshList = useCallback(async () => {
    try {
      const list = await listSignatures()
      setSaved(list)
      return list
    } catch {
      onNotify('Could not load saved signatures.', 'error')
      return []
    } finally {
      setLoadingList(false)
    }
  }, [onNotify])

  // Load saved signatures on mount; start on "Add new" if there are none yet
  useEffect(() => {
    refreshList().then((list) => {
      if (list.length === 0) setMode('new')
    })
  }, [refreshList])

  // Free the object URL of the local preview when it changes
  useEffect(() => {
    return () => {
      if (newPreview) URL.revokeObjectURL(newPreview)
    }
  }, [newPreview])

  const selectedSig = saved.find((s) => s.filename === selected) ?? null

  const handleSelect = async (sig: SavedSignature) => {
    setSelecting(sig.filename)
    try {
      const blob = await getSignatureBlob(sig.filename)
      setSelected(sig.filename)
      onSignatureReady(blob)
    } catch {
      onNotify(`Could not load signature "${sig.name}".`, 'error')
    } finally {
      setSelecting(null)
    }
  }

  const clearSelection = () => {
    setSelected(null)
    onSignatureReady(null)
  }

  const resetNewForm = () => {
    setNewFile(null)
    setNewPreview(null)
    setNewName('')
    setNameError(null)
  }

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const file = acceptedFiles[0]
    if (!file) return
    setNewFile(file)
    setNewPreview(URL.createObjectURL(file))
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'] },
    maxFiles: 1,
  })

  const handleSave = async () => {
    if (!newFile) return
    const name = newName.trim()
    if (!NAME_RE.test(name)) {
      setNameError('Use 1–50 letters, numbers, spaces, - or _ (start with a letter or number).')
      return
    }
    if (saved.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      setNameError(`"${name}" is already taken. Choose another name.`)
      return
    }

    setSaving(true)
    setNameError(null)
    try {
      const created = await saveSignature(name, newFile)
      await refreshList()
      setSelected(created.filename)
      onSignatureReady(newFile)
      resetNewForm()
      setMode('saved')
      onNotify(`Signature "${created.name}" saved.`, 'success')
    } catch (err) {
      setNameError(errorMessage(err, 'Could not save the signature.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-step-badge">2</div>
        <h2 className="card-title">Add your signature</h2>
      </div>

      {/* Saved / Add new switch */}
      <div className="sig-tabs" role="tablist" aria-label="Signature source">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'saved'}
          className={`sig-tab ${mode === 'saved' ? 'active' : ''}`}
          onClick={() => setMode('saved')}
          id="sig-tab-saved"
        >
          Saved{saved.length > 0 ? ` (${saved.length})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'new'}
          className={`sig-tab ${mode === 'new' ? 'active' : ''}`}
          onClick={() => setMode('new')}
          id="sig-tab-new"
        >
          + Add new
        </button>
      </div>

      {mode === 'saved' ? (
        loadingList ? (
          <p className="generate-hint">Loading saved signatures…</p>
        ) : saved.length === 0 ? (
          <div className="sig-empty">
            <p className="dropzone-label">No saved signatures yet</p>
            <button type="button" className="btn btn-outline" onClick={() => setMode('new')}>
              Add your first signature
            </button>
          </div>
        ) : (
          <>
            <label htmlFor="signature-select" className="sig-field-label">
              Choose a signature
            </label>
            <SignatureSelect
              signatures={saved}
              value={selecting ?? selected}
              loading={selecting !== null}
              onChange={handleSelect}
            />

            {/* Only the selected signature is shown */}
            {selectedSig && (
              <div className="sig-selected-preview">
                <img
                  src={signatureImageUrl(selectedSig.filename)}
                  alt={`Signature: ${selectedSig.name}`}
                  className="sig-preview"
                />
              </div>
            )}
          </>
        )
      ) : (
        <>
          {/* Drop zone */}
          <div
            {...getRootProps()}
            className={`sig-upload-area ${isDragActive ? 'drag-over' : ''} ${newPreview ? 'has-preview' : ''}`}
            id="signature-upload-dropzone"
            aria-label="Upload signature image"
          >
            <input {...getInputProps()} id="signature-file-input" />

            {newPreview ? (
              <img src={newPreview} alt="New signature preview" className="sig-preview" />
            ) : (
              <>
                <div className="dropzone-icon" style={{ margin: '0 auto 0.75rem' }}>
                  <ImageIcon />
                </div>
                <p className="dropzone-label">
                  {isDragActive ? 'Drop your signature image here' : 'Click or drag to upload signature'}
                </p>
                <p className="dropzone-sublabel">PNG or JPG</p>
              </>
            )}
          </div>

          {newFile ? (
            <div className="sig-save-form">
              <label htmlFor="signature-name-input" className="sig-field-label">
                Signature name
              </label>
              <input
                id="signature-name-input"
                className={`sig-name-input ${nameError ? 'invalid' : ''}`}
                type="text"
                placeholder="e.g. Akash Saha"
                value={newName}
                maxLength={50}
                autoFocus
                onChange={(e) => {
                  setNewName(e.target.value)
                  setNameError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSave()
                }}
              />
              {nameError && <p className="sig-field-error">{nameError}</p>}
              <div className="btn-row" style={{ marginTop: '0.6rem' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  onClick={handleSave}
                  disabled={saving || newName.trim() === ''}
                  id="save-sig-btn"
                >
                  {saving ? 'Saving…' : 'Save & use'}
                </button>
                <button type="button" className="btn btn-outline" onClick={resetNewForm} disabled={saving}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <p className="generate-hint" style={{ marginTop: '0.6rem' }}>
              Upload an image, then give it a unique name to save it.
            </p>
          )}
        </>
      )}

      {/* Currently selected signature */}
      {selectedSig && (
        <div className="btn-row" style={{ marginTop: '0.75rem' }}>
          <span className="status-pill success sig-selected-pill" style={{ flex: 1 }}>
            <CheckIcon /> Using “{selectedSig.name}”
          </span>
          <button className="btn btn-outline" onClick={clearSelection} id="clear-sig-btn" type="button">
            Clear
          </button>
        </div>
      )}
    </div>
  )
}
