import React, { useEffect, useState } from 'react'
import { apiErrorMessage, requestPasswordReset, resetPassword, verifyPasswordReset, type CodeSent } from '../api'
import { CODE_LENGTH, isStrongPassword } from '../authRules'
import { CodeInput, PasswordInput, PasswordRules, Star } from './AuthFields'

interface ForgotPasswordProps {
  initialEmail: string
  closeButton: React.ReactNode
  onBack: () => void
  onDone: (email: string) => void
}

type Step = 'email' | 'code' | 'password'

const TITLES: Record<Step, string> = {
  email: 'Forgot your password?',
  code: 'Check your email',
  password: 'Choose a new password',
}
const BUTTONS: Record<Step, string> = { email: 'Send code', code: 'Verify code', password: 'Change password' }

/** Forgotten password, in three steps: email address, the emailed code, the new password (typed twice). */
export const ForgotPassword: React.FC<ForgotPasswordProps> = ({ initialEmail, closeButton, onBack, onDone }) => {
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState(initialEmail)
  const [sent, setSent] = useState<CodeSent | null>(null)
  const [code, setCode] = useState('')
  const [ticket, setTicket] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [resendWait, setResendWait] = useState(0) // seconds until "resend" is allowed

  useEffect(() => {
    if (resendWait <= 0) return
    const timer = setTimeout(() => setResendWait((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendWait])

  const address = sent?.email ?? email
  const mismatch = confirm !== '' && confirm !== password

  /** Run one request with the busy / error handling every step shares. */
  const attempt = async (action: () => Promise<void>, fallback: string) => {
    if (busy) return
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      await action()
    } catch (err) {
      setError(await apiErrorMessage(err, fallback))
      // The reset ran out of time: only starting again helps
      if (step === 'password' && (err as { response?: { status?: number } })?.response?.status === 410) {
        setStep('email')
        setPassword('')
        setConfirm('')
      }
    } finally {
      setBusy(false)
    }
  }

  const sendCode = async (to: string) => {
    const result = await requestPasswordReset(to)
    setSent(result)
    setCode('')
    setResendWait(result.resend_in)
    setStep('code')
  }

  const resend = () =>
    attempt(async () => {
      await sendCode(address)
      setInfo('A new code was requested. The earlier one no longer works.')
    }, 'Could not send a new code.')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (step === 'email') {
      attempt(() => sendCode(email), 'Could not send the code. Please try again.')
      return
    }
    if (step === 'code') {
      if (code.length !== CODE_LENGTH) {
        setError(`Enter the ${CODE_LENGTH}-digit code from the email.`)
        return
      }
      attempt(async () => {
        setTicket(await verifyPasswordReset(address, code))
        setStep('password')
      }, 'Could not check the code. Please try again.')
      return
    }
    if (!isStrongPassword(password)) {
      setError('Your password does not meet all the rules listed under it.')
      return
    }
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }
    attempt(async () => {
      await resetPassword(address, ticket, password)
      onDone(address)
    }, 'Could not change the password. Please try again.')
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      {closeButton}
      <h2 className="auth-title" id="auth-dialog-title">
        {TITLES[step]}
      </h2>
      <p className="auth-subtitle">
        {step === 'email' && 'Enter your account’s email and we will send you a code.'}
        {step === 'code' && sent && (
          <>
            If <strong>{sent.email}</strong> has an account, we sent it a {CODE_LENGTH}-digit code. It is valid for{' '}
            {Math.round(sent.expires_in / 60)} minutes.
          </>
        )}
        {step === 'password' && 'Your code is verified. Enter your new password twice.'}
      </p>

      {step === 'email' && (
        <div className="auth-field">
          <label htmlFor="forgot-email" className="sig-field-label">
            Email <Star />
          </label>
          <input
            id="forgot-email"
            className="sig-name-input"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            autoFocus
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              setError(null)
            }}
          />
        </div>
      )}

      {step === 'code' && (
        <div className="auth-field">
          <label htmlFor="forgot-code" className="sig-field-label">
            Verification code <Star />
          </label>
          <CodeInput
            id="forgot-code"
            value={code}
            onChange={(value) => {
              setCode(value)
              setError(null)
            }}
          />
        </div>
      )}

      {step === 'password' && (
        <>
          <div className="auth-field">
            <label htmlFor="forgot-password" className="sig-field-label">
              New password <Star />
            </label>
            <PasswordInput
              id="forgot-password"
              value={password}
              onChange={(value) => {
                setPassword(value)
                setError(null)
              }}
              autoComplete="new-password"
              autoFocus
              describedBy="forgot-password-rules"
            />
            <PasswordRules id="forgot-password-rules" password={password} />
          </div>
          <div className="auth-field">
            <label htmlFor="forgot-confirm" className="sig-field-label">
              Confirm new password <Star />
            </label>
            <PasswordInput
              id="forgot-confirm"
              value={confirm}
              onChange={(value) => {
                setConfirm(value)
                setError(null)
              }}
              autoComplete="new-password"
              invalid={mismatch}
              describedBy={mismatch ? 'forgot-mismatch' : undefined}
            />
            {mismatch && !error && (
              <p className="sig-field-error" id="forgot-mismatch">
                The two passwords do not match.
              </p>
            )}
          </div>
        </>
      )}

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

      <button type="submit" className="btn btn-primary btn-full auth-submit" disabled={busy} id="forgot-submit-btn">
        {busy ? 'Please wait…' : BUTTONS[step]}
      </button>

      {step === 'code' && (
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
      )}
      <p className="auth-switch">
        <button type="button" className="link-btn" onClick={onBack} disabled={busy} id="forgot-back-btn">
          Back to log in
        </button>
      </p>
    </form>
  )
}
