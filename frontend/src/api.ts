import axios from 'axios'
import type { PagePositions, PagePreview, SavedSignature, User } from './types'

// Dev: talk to the local backend directly. Production build: go through the
// nginx proxy (/api/ -> backend container), so it works on any host.
const BASE = import.meta.env.DEV ? 'http://localhost:8000' : '/api'

// ── Accounts ─────────────────────────────────────────────────────────────────
// The login token is kept in localStorage so a refresh keeps you logged in,
// and is sent with every request; only the saved-signature endpoints need it.
const TOKEN_KEY = 'oxbow_pdf_token'

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null // storage blocked: stay logged out
  }
}

function storeToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* storage blocked: the login lasts until the page is reloaded */
  }
}

let authToken = readToken()

axios.interceptors.request.use((config) => {
  if (authToken) config.headers.set('Authorization', `Bearer ${authToken}`)
  return config
})

function startSession(data: { token: string; user: User }): User {
  authToken = data.token
  storeToken(data.token)
  return data.user
}

/** What the server says after emailing a verification code. */
export interface CodeSent {
  email: string
  expires_in: number // seconds the code stays valid
  resend_in: number // seconds until another code can be requested
}

/** Registration step 1: check the details and email a verification code. No account exists yet. */
export async function startRegistration(details: {
  name: string
  email: string
  phone: string
  password: string
}): Promise<CodeSent> {
  const res = await axios.post(BASE + '/auth/register', details)
  return res.data
}

/** Whether an account already uses this email / phone number (checked while the form is filled in). */
export async function checkRegistration(details: {
  email?: string
  phone?: string
}): Promise<{ email_taken: boolean; phone_taken: boolean }> {
  const res = await axios.post(BASE + '/auth/register/check', details)
  return res.data
}

/** Email a new verification code for a registration that is waiting. */
export async function resendRegistrationCode(email: string): Promise<CodeSent> {
  const res = await axios.post(BASE + '/auth/register/resend', { email })
  return res.data
}

/** Registration step 2: confirm the emailed code. This creates the account and logs in. */
export async function verifyRegistration(email: string, code: string): Promise<User> {
  const res = await axios.post(BASE + '/auth/register/verify', { email, code })
  return startSession(res.data)
}

/** Log in to an existing account. */
export async function loginUser(email: string, password: string): Promise<User> {
  const res = await axios.post(`${BASE}/auth/login`, { email, password })
  return startSession(res.data)
}

/** Forgotten password, step 1 (and "resend"): email a code. Unknown emails get the same answer. */
export async function requestPasswordReset(email: string): Promise<CodeSent> {
  const res = await axios.post(`${BASE}/auth/password/forgot`, { email })
  return res.data
}

/** Step 2: check the emailed code. Returns the ticket that allows one password change. */
export async function verifyPasswordReset(email: string, code: string): Promise<string> {
  const res = await axios.post(`${BASE}/auth/password/verify`, { email, code })
  return res.data.ticket
}

/** Step 3: set the new password. */
export async function resetPassword(email: string, ticket: string, password: string): Promise<void> {
  await axios.post(`${BASE}/auth/password/reset`, { email, ticket, password })
}

export function logoutUser(): void {
  authToken = null
  storeToken(null)
}

/** The user from a previous visit, or null when not logged in (or the login expired). */
export async function restoreUser(): Promise<User | null> {
  if (!authToken) return null
  try {
    const res = await axios.get(`${BASE}/auth/me`)
    return res.data
  } catch (err) {
    // Forget the token only if the server rejected it, not when the server is unreachable
    if ((err as { response?: { status?: number } })?.response?.status === 401) logoutUser()
    return null
  }
}

/** Render a PDF page as a base64 PNG image. */
export async function previewPdfPage(
  pdfFile: File | Blob,
  pageNumber: number,
  dpi = 150,
  signal?: AbortSignal,
): Promise<PagePreview> {
  const form = new FormData()
  form.append('pdf', pdfFile instanceof File ? pdfFile : new File([pdfFile], 'document.pdf'))
  form.append('page_number', String(pageNumber))
  form.append('dpi', String(dpi))

  const res = await axios.post(`${BASE}/preview-pdf`, form, {
    signal,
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

// Saved signatures belong to the logged-in user; these calls fail with 401 otherwise.

/** List the user's saved signatures, newest first. */
export async function listSignatures(): Promise<SavedSignature[]> {
  const res = await axios.get(`${BASE}/signatures`)
  return res.data
}

/**
 * Download a saved signature image as a Blob, ready to send to /sign-pdf.
 * (The image needs the login token, so it can't be loaded by a plain <img src>.)
 */
export async function getSignatureBlob(filename: string): Promise<Blob> {
  const res = await axios.get(`${BASE}/signatures/${encodeURIComponent(filename)}`, {
    responseType: 'blob',
  })
  return res.data
}

/** Store a new signature in the user's account, under a name unique to them. */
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

/** Put a PDF's pages in a new order: `order` holds every zero-based page index once. */
export async function reorderPdfPages(file: File, order: number[]): Promise<Blob> {
  const form = new FormData()
  form.append('pdf', file)
  form.append('order', JSON.stringify(order))
  return postForPdf('/reorder-pdf-pages', form)
}

/**
 * Small pictures of every page, delivered as the server draws them.
 * Uses fetch because axios cannot read a response line by line in the browser.
 */
export async function streamPageThumbnails(
  file: File,
  signal: AbortSignal,
  on: {
    total: (pages: number) => void
    images: (batch: (string | null)[]) => void // next pages in order; null = could not be drawn
  },
): Promise<void> {
  const form = new FormData()
  form.append('pdf', file)
  const res = await fetch(`${BASE}/page-thumbnails`, { method: 'POST', body: form, signal })
  if (!res.ok || !res.body) {
    // Same shape as an axios error, so apiErrorMessage can read it
    throw Object.assign(new Error('Thumbnails failed'), { response: { data: await res.blob() } })
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    const lines = (rest + decoder.decode(value, { stream: true })).split('\n')
    rest = lines.pop() ?? ''
    const batch: (string | null)[] = []
    for (const line of lines) {
      const data = JSON.parse(line) as { total?: number; image?: string | null }
      if (data.total !== undefined) on.total(data.total)
      else batch.push(data.image ?? null)
    }
    if (batch.length) on.images(batch)
  }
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
