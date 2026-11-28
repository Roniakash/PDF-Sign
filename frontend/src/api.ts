import axios from 'axios'
import type { PagePositions, PagePreview, SavedSignature } from './types'

// Dev: talk to the local backend directly. Production build: go through the
// nginx proxy (/api/ -> backend container), so it works on any host.
const BASE = import.meta.env.DEV ? 'http://localhost:8000' : '/api'

/** Render a PDF page as a base64 PNG image. */
export async function previewPdfPage(
  pdfFile: File | Blob,
  pageNumber: number,
  dpi = 150,
): Promise<PagePreview> {
  const form = new FormData()
  form.append('pdf', pdfFile instanceof File ? pdfFile : new File([pdfFile], 'document.pdf'))
  form.append('page_number', String(pageNumber))
  form.append('dpi', String(dpi))

  const res = await axios.post(`${BASE}/preview-pdf`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return res.data
}

/**
 * Sign a PDF — signature placement is controlled entirely by the backend.
 * Returns the signed PDF as a Blob.
 */
export async function signPdf(
  pdfFile: File,
  signatureBlob: Blob,
  positions: PagePositions = {},
): Promise<Blob> {
  const form = new FormData()
  form.append('pdf', pdfFile)
  form.append('signature', signatureBlob, 'signature.png')
  form.append('positions', JSON.stringify(positions))

  const res = await axios.post(`${BASE}/sign-pdf`, form, {
    responseType: 'blob',
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return res.data
}

/** List saved signatures, newest first. */
export async function listSignatures(): Promise<SavedSignature[]> {
  const res = await axios.get(`${BASE}/signatures`)
  return res.data
}

/** URL of a saved signature image (for <img src>). */
export function signatureImageUrl(filename: string): string {
  return `${BASE}/signatures/${encodeURIComponent(filename)}`
}

/** Download a saved signature image as a Blob, ready to send to /sign-pdf. */
export async function getSignatureBlob(filename: string): Promise<Blob> {
  const res = await axios.get(signatureImageUrl(filename), { responseType: 'blob' })
  return res.data
}

/** Store a new signature under a unique name. */
export async function saveSignature(name: string, file: File): Promise<SavedSignature> {
  const form = new FormData()
  form.append('name', name)
  form.append('signature', file)
  const res = await axios.post(`${BASE}/signatures`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return res.data
}

// ── PDF tools ────────────────────────────────────────────────────────────────

/** POST files as multipart form data and get a PDF back. */
async function postForPdf(path: string, form: FormData): Promise<Blob> {
  const res = await axios.post(`${BASE}${path}`, form, {
    responseType: 'blob',
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return res.data
}

/** Page count of each PDF, in the order given (null when a file can't be read). */
export async function getPdfPageCounts(files: File[]): Promise<(number | null)[]> {
  const form = new FormData()
  files.forEach((f) => form.append('files', f))
  const res = await axios.post(`${BASE}/pdf-info`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return (res.data as { pages: number | null }[]).map((d) => d.pages)
}

/** Join PDFs into one, in the order given. */
export async function mergePdfs(files: File[]): Promise<Blob> {
  const form = new FormData()
  files.forEach((f) => form.append('files', f))
  return postForPdf('/merge-pdfs', form)
}

export type CompressLevel = 'low' | 'medium' | 'high'

/** Make a PDF smaller. The same file comes back if it can't be reduced. */
export async function compressPdf(file: File, level: CompressLevel): Promise<Blob> {
  const form = new FormData()
  form.append('pdf', file)
  form.append('level', level)
  return postForPdf('/compress-pdf-size', form)
}

/**
 * Compress a PDF to at most `targetBytes`, at the best quality that fits.
 * If that size can't be reached, the smallest possible file comes back,
 * so compare the result's size with the target.
 */
export async function compressPdfToSize(file: File, targetBytes: number): Promise<Blob> {
  const form = new FormData()
  form.append('pdf', file)
  form.append('target_bytes', String(Math.floor(targetBytes)))
  return postForPdf('/compress-pdf-size', form)
}

/** Convert images / text / office documents into one PDF, in the order given. */
export async function convertToPdf(files: File[]): Promise<Blob> {
  const form = new FormData()
  files.forEach((f) => form.append('files', f))
  return postForPdf('/convert-to-pdf', form)
}

/** Which file types the converter accepts, and how office files are converted. */
export async function getConvertFormats(): Promise<{
  extensions: string[]
  office_converter: 'libreoffice' | 'basic'
}> {
  const res = await axios.get(`${BASE}/convert-to-pdf/formats`)
  return res.data
}

export type FromPdfTarget = 'jpg' | 'docx' | 'pptx' | 'xlsx' | 'pdfa'

/** Which "convert from PDF" formats the server can produce. */
export async function getFromPdfFormats(): Promise<{
  targets: Record<FromPdfTarget, boolean>
  pptx_mode: 'editable' | 'images'
}> {
  const res = await axios.get(`${BASE}/convert-from-pdf/formats`)
  return res.data
}

/** Convert a PDF to another format. `note` is an optional message the server sends with the file. */
export async function convertFromPdf(
  file: File,
  target: FromPdfTarget,
): Promise<{ blob: Blob; note: string | null }> {
  const form = new FormData()
  form.append('pdf', file)
  form.append('target', target)
  const res = await axios.post(`${BASE}/convert-from-pdf`, form, {
    responseType: 'blob',
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  const note = res.headers['x-convert-note']
  return { blob: res.data, note: typeof note === 'string' && note ? note : null }
}

/**
 * The server's error message for a failed request. Requests that expect a PDF
 * receive the error as a Blob, so it has to be read and parsed first.
 */
export async function apiErrorMessage(err: unknown, fallback: string): Promise<string> {
  const data = (err as { response?: { data?: unknown } })?.response?.data
  try {
    const body = data instanceof Blob ? JSON.parse(await data.text()) : data
    const detail = (body as { detail?: unknown })?.detail
    if (typeof detail === 'string') return detail
  } catch {
    /* not JSON: use the fallback */
  }
  return fallback
}

/** Health check */
export async function healthCheck(): Promise<boolean> {
  try {
    await axios.get(`${BASE}/health`, { timeout: 3000 })
    return true
  } catch {
    return false
  }
}
