import React, { useState } from 'react'
import { CODE_LENGTH, PASSWORD_RULES } from '../authRules'

const EyeIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

const EyeOffIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2" />
    <path d="M6.6 6.6A17.3 17.3 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    <line x1="3" y1="3" x2="21" y2="21" />
  </svg>
)

export const Star = () => (
  <span className="required-star" aria-hidden="true">
    *
  </span>
)

interface PasswordInputProps {
  id: string
  value: string
  onChange: (value: string) => void
  autoComplete: 'new-password' | 'current-password'
  autoFocus?: boolean
  invalid?: boolean
  describedBy?: string
}

/** Password box with a show / hide (eye) button. */
export const PasswordInput: React.FC<PasswordInputProps> = ({ id, value, onChange, autoComplete, autoFocus, invalid, describedBy }) => {
  const [shown, setShown] = useState(false)
  return (
    <div className="password-field">
      <input
        id={id}
        className={`sig-name-input ${invalid ? 'invalid' : ''}`}
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        maxLength={128}
        required
        autoFocus={autoFocus}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="password-toggle"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        title={shown ? 'Hide password' : 'Show password'}
        id={`${id}-toggle`}
      >
        {shown ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  )
}

/** The password rules; each turns green as it is met. */
export const PasswordRules: React.FC<{ id: string; password: string }> = ({ id, password }) => (
  <ul className="auth-rules" id={id}>
    {PASSWORD_RULES.map((rule) => {
      const ok = rule.test(password)
      return (
        <li key={rule.label} className={ok ? 'ok' : ''}>
          <span aria-hidden="true">{ok ? '✓' : '•'}</span> {rule.label}
        </li>
      )
    })}
  </ul>
)

/** Box for the emailed code. */
export const CodeInput: React.FC<{ id: string; value: string; onChange: (value: string) => void }> = ({ id, value, onChange }) => (
  <input
    id={id}
    className="sig-name-input auth-code-input"
    type="text"
    inputMode="numeric"
    autoComplete="one-time-code"
    required
    autoFocus
    value={value}
    onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
  />
)
