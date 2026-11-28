import React, { useCallback } from 'react'
import { useDropzone, type Accept } from 'react-dropzone'

interface FilePickerProps {
  id: string
  accept?: Accept // omit to allow any file type
  multiple?: boolean
  label: string
  hint: string
  onFiles: (files: File[]) => void
  onRejected?: (names: string[]) => void
  compact?: boolean // smaller area, used once files are already listed
}

const UploadIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
)

/** Click-or-drop area for choosing one or more files. */
export const FilePicker: React.FC<FilePickerProps> = ({
  id,
  accept,
  multiple = false,
  label,
  hint,
  onFiles,
  onRejected,
  compact = false,
}) => {
  const onDrop = useCallback(
    (accepted: File[], rejected: { file: File }[]) => {
      if (accepted.length) onFiles(accepted)
      if (rejected.length && onRejected) onRejected(rejected.map((r) => r.file.name))
    },
    [onFiles, onRejected],
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, accept, multiple })

  return (
    <div
      {...getRootProps()}
      className={`dropzone-area ${compact ? 'compact' : ''} ${isDragActive ? 'drag-over' : ''}`}
      id={id}
      role="button"
      aria-label={label}
      tabIndex={0}
    >
      <input {...getInputProps()} id={`${id}-input`} />
      <div className="dropzone-icon">
        <UploadIcon />
      </div>
      <div>
        <p className="dropzone-label">{isDragActive ? 'Drop the files here' : label}</p>
        <p className="dropzone-sublabel">{hint}</p>
      </div>
    </div>
  )
}
