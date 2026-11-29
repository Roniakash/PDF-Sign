import React, { useEffect, useRef, useState } from 'react'
import {
  apiErrorMessage,
  checkRegistration,
  loginUser,
  resendRegistrationCode,
  startRegistration,
  verifyRegistration,
  type CodeSent,
} from '../api'
import type { AuthMode } from '../auth'
import { CODE_LENGTH, isStrongPassword } from '../authRules'
import type { User } from '../types'
import { CodeInput, PasswordInput, PasswordRules, Star } from './AuthFields'
import { ForgotPassword } from './ForgotPassword'

interface AuthModalProps {
  initialMode: AuthMode
  onClose: () => void
  onAuthenticated: (user: User, mode: AuthMode) => void
}

const PHONE_RE = /^\+?[0-9]{7,15}$/ // after spaces, dashes and brackets are removed
const EMAIL_RE = /^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/
const cleanPhone = (phone: string) => phone.replace(/[\s().-]/g, '')

/** Log in / register dialog. Registering is two steps: details, then the code emailed to the address. */
export const AuthModal: React.FC<AuthModalProps> = ({ initialMode, onClose, onAuthenticated }) => {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false) // the "forgot password" steps are open
  const [notice, setNotice] = useState<string | null>(null) // good news above the log in form

  // Email verification step (set once a code has been emailed)
  const [sent, setSent] = useState<CodeSent | null>(null)
  const [code, setCode] = useState('')
  const [info, setInfo] = useState<string | null>(null)
  const [resendWait, setResendWait] = useState(0) // seconds until "resend" is allowed

  // "Already registered" messages, found while the register form is being filled in
  const [emailTaken, setEmailTaken] = useState(false)
  const [phoneTaken, setPhoneTaken] = useState(false)

  // Shortly after typing stops, ask the server whether the email is already registered
  useEffect(() => {
    const value = email.trim()
    if (mode !== 'register' || !EMAIL_RE.test(value)) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const result = await checkRegistration({ email: value })
        if (!cancelled) setEmailTaken(result.email_taken)
      } catch {
        /* the check is a convenience: the server checks again on submit */
      }
    }, 450)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [email, mode])

  // The same for the phone number
  useEffect(() => {
    const value = cleanPhone(phone)
    if (mode !== 'register' || !PHONE_RE.test(value)) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const result = await checkRegistration({ phone: value })
        if (!cancelled) setPhoneTaken(result.phone_taken)
      } catch {
        /* the server checks again on submit */
      }
    }, 450)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [phone, mode])

  // A native modal dialog keeps keyboard focus inside it and closes on Escape
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  // Count down to when another code may be requested
  useEffect(() => {
    if (resendWait <= 0) return
    const timer = setTimeout(() => setResendWait((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendWait])

  const switchMode = (next: AuthMode) => {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  const openForgot = () => {
    setForgot(true)
    setError(null)
    setNotice(null)
  }

  const fail = async (err: unknown, fallback: string) => {
    setError(await apiErrorMessage(err, fallback))
    setBusy(false)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return

    if (mode === 'login') {
      setBusy(true)
      setError(null)
      try {
        onAuthenticated(await loginUser(email, password), 'login')
      } catch (err) {
        await fail(err, 'Could not log in. Is the backend running?')
      }
      return
    }

    if (emailTaken || phoneTaken) {
      setError('Fix the highlighted fields first.')
      return
    }
    if (!PHONE_RE.test(cleanPhone(phone))) {
      setError('Enter a valid phone number: 7–15 digits, with an optional + country code.')
      return
    }
    if (!isStrongPassword(password)) {
      setError('Your password does not meet all the rules listed under it.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await startRegistration({ name, email, phone, password })
      setSent(result)
      setCode('')
      setInfo(null)
      setResendWait(result.resend_in)
      setBusy(false)
    } catch (err) {
      await fail(err, 'Could not start the registration. Is the backend running?')
    }
  }

  const verify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !sent) return
    if (code.length !== CODE_LENGTH) {
      setError(`Enter the ${CODE_LENGTH}-digit code from the email.`)
      return
    }
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      onAuthenticated(await verifyRegistration(sent.email, code), 'register')
    } catch (err) {
      await fail(err, 'Could not verify the code. Is the backend running?')
    }
  }

  const resend = async () => {
    if (busy || !sent || resendWait > 0) return
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      const result = await resendRegistrationCode(sent.email)
      setSent(result)
      setCode('')
      setResendWait(result.resend_in)
      setInfo('A new code is on its way. The earlier one no longer works.')
      setBusy(false)
    } catch (err) {
      await fail(err, 'Could not send a new code.')
    }
  }

  const backToDetails = () => {
    setSent(null)
    setError(null)
    setInfo(null)
  }

  const isRegister = mode === 'register'

  const closeButton = (
    <button type="button" className="auth-close" onClick={onClose} aria-label="Close">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
        <line x1="6" y1="6" x2="18" y2="18" />
        <line x1="18" y1="6" x2="6" y2="18" />
      </svg>
    </button>
  )

  return (
    <dialog
      ref={dialogRef}
      className="auth-dialog"
      aria-labelledby="auth-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        // A click on the dimmed backdrop lands on the <dialog> element itself
        if (e.target === dialogRef.current) onClose()
      }}
    >
      {forgot ? (
        <ForgotPassword
          initialEmail={email}
          closeButton={closeButton}
          onBack={() => setForgot(false)}
          onDone={(resetEmail) => {
            setForgot(false)
            setEmail(resetEmail)
            setPassword('')
            setNotice('Your password was changed. Log in with your new password.')
          }}
        />
      ) : sent ? (
        /* ── Step 2 of registering: the emailed code ── */
        <form className="auth-form" onSubmit={verify}>
          {closeButton}

          <h2 className="auth-title" id="auth-dialog-title">
            Check your email
          </h2>
          <p className="auth-subtitle">
            We sent a {CODE_LENGTH}-digit code to <strong>{sent.email}</strong>. Enter it below to finish creating
            your account. It is valid for {Math.round(sent.expires_in / 60)} minutes.
          </p>

          <div className="auth-field">
            <label htmlFor="auth-code" className="sig-field-label">
              Verification code <Star />
            </label>
            <CodeInput
              id="auth-code"
              value={code}
              onChange={(value) => {
                setCode(value)
                setError(null)
              }}
            />
          </div>

          {error && (
            <p className="sig-field-error" role="alert">
              {error}
            </p>
          )}
          {info && (
            <p className="auth-hint" role="status">
              {info}
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-full auth-submit" disabled={busy} id="auth-verify-btn">
            {busy ? 'Please wait…' : 'Verify & create account'}
          </button>

          <p className="auth-switch">
            Didn’t get it? Check spam, or{' '}
            {resendWait > 0 ? (
              <span>resend in {resendWait}s</span>
            ) : (
              <button type="button" className="link-btn" onClick={resend} disabled={busy}>
                resend the code
              </button>
            )}
            .
          </p>
          <p className="auth-switch">
            <button type="button" className="link-btn" onClick={backToDetails} disabled={busy}>
              Change my details
            </button>
          </p>
        </form>
      ) : (
        /* ── Log in, or step 1 of registering ── */
        <form className="auth-form" onSubmit={submit}>
          {closeButton}

          <h2 className="auth-title" id="auth-dialog-title">
            {isRegister ? 'Create your account' : 'Welcome back'}
          </h2>
          <p className="auth-subtitle">
            {isRegister
              ? 'Register to save your signatures and reuse them any time.'
              : 'Log in to use your saved signatures.'}
          </p>

          <div className="sig-tabs" role="tablist" aria-label="Log in or register">
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              className={`sig-tab ${!isRegister ? 'active' : ''}`}
              onClick={() => switchMode('login')}
              id="auth-tab-login"
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              className={`sig-tab ${isRegister ? 'active' : ''}`}
              onClick={() => switchMode('register')}
              id="auth-tab-register"
            >
              Register
            </button>
          </div>

          {notice && (
            <p className="auth-notice" role="status">
              {notice}
            </p>
          )}

          {isRegister && (
            <div className="auth-field">
              <label htmlFor="auth-name" className="sig-field-label">
                Full name <Star />
              </label>
              <input
                id="auth-name"
                className="sig-name-input"
                type="text"
                autoComplete="name"
                maxLength={60}
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="auth-email" className="sig-field-label">
              Email <Star />
            </label>
            <input
              id="auth-email"
              className={`sig-name-input ${isRegister && emailTaken ? 'invalid' : ''}`}
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              autoFocus={!isRegister}
              value={email}
              aria-invalid={isRegister && emailTaken}
              aria-describedby={isRegister && emailTaken ? 'auth-email-taken' : undefined}
              onChange={(e) => {
                setEmail(e.target.value)
                setEmailTaken(false)
                setError(null)
              }}
            />
            {isRegister && emailTaken && (
              <p className="sig-field-error" id="auth-email-taken" role="alert">
                This email is already registered.{' '}
                <button type="button" className="link-btn" onClick={() => switchMode('login')}>
                  Log in instead
                </button>
              </p>
            )}
          </div>

          {isRegister && (
            <div className="auth-field">
              <label htmlFor="auth-phone" className="sig-field-label">
                Phone number <Star />
              </label>
              <input
                id="auth-phone"
                className={`sig-name-input ${phoneTaken ? 'invalid' : ''}`}
                type="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                maxLength={24}
                required
                value={phone}
                aria-invalid={phoneTaken}
                aria-describedby={phoneTaken ? 'auth-phone-taken' : undefined}
                onChange={(e) => {
                  setPhone(e.target.value)
                  setPhoneTaken(false)
                  setError(null)
                }}
              />
              {phoneTaken && (
                <p className="sig-field-error" id="auth-phone-taken" role="alert">
                  This phone number is already registered. Use a different number.
                </p>
              )}
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="auth-password" className="sig-field-label">
              Password <Star />
            </label>
            <PasswordInput
              key={mode}
              id="auth-password"
              value={password}
              onChange={setPassword}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              describedBy={isRegister ? 'auth-password-rules' : undefined}
            />
            {isRegister ? (
              <PasswordRules id="auth-password-rules" password={password} />
            ) : (
              <div className="auth-forgot">
                <button type="button" className="link-btn" onClick={openForgot} id="auth-forgot-btn">
                  Forgot password?
                </button>
              </div>
            )}
          </div>

          {error && (
            <p className="sig-field-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-full auth-submit" disabled={busy} id="auth-submit-btn">
            {busy ? (isRegister ? 'Sending code…' : 'Please wait…') : isRegister ? 'Create account' : 'Log in'}
          </button>

          <p className="auth-switch">
            {isRegister ? 'Already have an account?' : 'New here?'}{' '}
            <button type="button" className="link-btn" onClick={() => switchMode(isRegister ? 'login' : 'register')}>
              {isRegister ? 'Log in' : 'Create an account'}
            </button>
          </p>
        </form>
      )}
    </dialog>
  )
}
