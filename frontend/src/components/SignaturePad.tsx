import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { getSignatureBlob, listSignatures, saveSignature } from '../api'
import { useAuth } from '../auth'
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
  // Guests can upload and sign; saving and reusing signatures needs an account
  const { user, openAuth } = useAuth()
  const userId = user?.id ?? null

  const [mode, setMode] = useState<Mode>('new')

  // Saved signatures of the logged-in user
  const [saved, setSaved] = useState<SavedSignature[]>([])
  const [images, setImages] = useState<Record<string, string>>({}) // filename -> object URL
  const [loadingList, setLoadingList] = useState(false)
  const [selected, setSelected] = useState<string | null>(null) // filename
  const [selecting, setSelecting] = useState<string | null>(null)
  const blobs = useRef(new Map<string, Blob>()) // filename -> downloaded image
  const imageUrls = useRef<string[]>([]) // object URLs to free when the account changes

  // Uploaded signature. It is used for signing straight away, saved or not.
  const [newFile, setNewFile] = useState<File | null>(null)
  const [newPreview, setNewPreview] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Latest values, for the account effect below (which must not re-run when they change)
  const selectedRef = useRef(selected)
  const newFileRef = useRef(newFile)
  useEffect(() => {
    selectedRef.current = selected
    newFileRef.current = newFile
  })

  const rememberImage = (filename: string, blob: Blob) => {
    const url = URL.createObjectURL(blob)
    imageUrls.current.push(url)
    blobs.current.set(filename, blob)
    setImages((prev) => ({ ...prev, [filename]: url }))
  }

  // Load the account's signatures on log in; drop them on log out.
  // The images need the login token, so they are downloaded here instead of by <img src>.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const loaded = blobs.current
    ;(async () => {
      setLoadingList(true)
      try {
        const list = await listSignatures()
        if (cancelled) return
        setSaved(list)
        // Open on the saved list, unless an upload is already in progress
        if (list.length > 0 && !newFileRef.current) setMode('saved')
        await Promise.all(
          list.map(async (sig) => {
            try {
              const blob = await getSignatureBlob(sig.filename)
              if (cancelled) return
              const url = URL.createObjectURL(blob)
              imageUrls.current.push(url)
              loaded.set(sig.filename, blob)
              setImages((prev) => ({ ...prev, [sig.filename]: url }))
            } catch {
              /* no thumbnail; choosing the signature tries the download again */
            }
          }),
        )
      } catch {
        if (!cancelled) onNotify('Could not load saved signatures.', 'error')
      } finally {
        if (!cancelled) setLoadingList(false)
      }
    })()

    return () => {
      cancelled = true
      imageUrls.current.forEach((url) => URL.revokeObjectURL(url))
      imageUrls.current = []
      loaded.clear()
      setSaved([])
      setImages({})
      setLoadingList(false)
      // A saved signature must not stay in use after its owner logs out
      if (selectedRef.current) {
        setSelected(null)
        onSignatureReady(null)
      }
    }
  }, [userId, onNotify, onSignatureReady])

  // Free the object URL of the local preview when it changes
  useEffect(() => {
    return () => {
      if (newPreview) URL.revokeObjectURL(newPreview)
    }
  }, [newPreview])

  const selectedSig = saved.find((s) => s.filename === selected) ?? null

  const resetNewForm = () => {
    setNewFile(null)
    setNewPreview(null)
    setNewName('')
    setNameError(null)
  }

  const handleSelect = async (sig: SavedSignature) => {
    setSelecting(sig.filename)
    try {
      let blob = blobs.current.get(sig.filename)
      if (!blob) {
        blob = await getSignatureBlob(sig.filename)
        rememberImage(sig.filename, blob)
      }
      setSelected(sig.filename)
      resetNewForm()
      onSignatureReady(blob)
    } catch {
      onNotify(`Could not load signature "${sig.name}".`, 'error')
    } finally {
      setSelecting(null)
    }
  }

  const clearSignature = () => {
    setSelected(null)
    resetNewForm()
    onSignatureReady(null)
  }

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      const file = acceptedFiles[0]
      if (!file) return
      setNewFile(file)
      setNewPreview(URL.createObjectURL(file))
      setNameError(null)
      setSelected(null)
      onSignatureReady(file) // ready to sign with: no account or saving needed
    },
    [onSignatureReady],
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'] },
    maxFiles: 1,
  })

  const handleSave = async () => {
    if (!newFile || saving) return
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
      rememberImage(created.filename, newFile)
      setSaved((prev) => [created, ...prev])
      setSelected(created.filename) // the same image stays in use, now as a saved signature
      resetNewForm()
      setMode('saved')
      onNotify(`Signature "${created.name}" saved to your account.`, 'success')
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
        !user ? (
          <div className="sig-empty">
            <p className="dropzone-label">Log in to use saved signatures</p>
            <p className="dropzone-sublabel" style={{ textAlign: 'center' }}>
              Saved signatures are kept privately in your account. You can still sign without one from “Add new”.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => openAuth('login')} id="sig-login-btn">
              Log in / Register
            </button>
          </div>
        ) : loadingList ? (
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
              images={images}
              value={selecting ?? selected}
              loading={selecting !== null}
              onChange={handleSelect}
            />

            {/* Only the selected signature is shown */}
            {selectedSig && images[selectedSig.filename] && (
              <div className="sig-selected-preview">
                <img
                  src={images[selectedSig.filename]}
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

          {!newFile ? (
            <p className="generate-hint" style={{ marginTop: '0.6rem' }}>
              {user
                ? 'Upload an image to sign with it. Name it to save it to your account.'
                : 'Upload an image to sign with it. No account needed.'}
            </p>
          ) : user ? (
            <div className="sig-save-form">
              <label htmlFor="signature-name-input" className="sig-field-label">
                Save to your account (optional)
              </label>
              <div className="btn-row">
                <input
                  id="signature-name-input"
                  className={`sig-name-input ${nameError ? 'invalid' : ''}`}
                  type="text"
                  placeholder="Signature name"
                  value={newName}
                  maxLength={50}
                  onChange={(e) => {
                    setNewName(e.target.value)
                    setNameError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSave()
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSave}
                  disabled={saving || newName.trim() === ''}
                  id="save-sig-btn"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
              {nameError && <p className="sig-field-error">{nameError}</p>}
            </div>
          ) : (
            <p className="generate-hint" style={{ marginTop: '0.6rem' }}>
              Want to reuse this signature next time?{' '}
              <button type="button" className="link-btn" onClick={() => openAuth('login')}>
                Log in or register
              </button>{' '}
              to save it.
            </p>
          )}
        </>
      )}

      {/* Signature currently in use */}
      {(selectedSig || newFile) && (
        <div className="btn-row" style={{ marginTop: '0.75rem' }}>
          <span className="status-pill success sig-selected-pill" style={{ flex: 1 }}>
            <CheckIcon /> {selectedSig ? `Using “${selectedSig.name}”` : 'Using uploaded signature'}
          </span>
          <button className="btn btn-outline" onClick={clearSignature} id="clear-sig-btn" type="button">
            Clear
          </button>
        </div>
      )}
    </div>
  )
}
