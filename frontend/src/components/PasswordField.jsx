import { useId, useState } from 'react'
import { Eye, EyeOff } from './icons'

/** Password input with a show/hide (eye) button. The value never leaves the browser except to Cognito. */
export default function PasswordField({ label, value, onChange, autoComplete = 'current-password', required = true, minLength }) {
  const [show, setShow] = useState(false)
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id} className="label" style={{ font: '500 11px var(--mono)', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--text-3)' }}>{label}</label>
      <div className="pw">
        <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete} required={required} minLength={minLength} spellCheck={false} />
        <button type="button" className="eye" onClick={() => setShow((s) => !s)} aria-pressed={show}
          aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  )
}
