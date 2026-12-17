import { useState } from 'react'
import { login } from '../auth'
import { MOCK } from '../config'

export default function Login({ onSignedIn }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [needsNew, setNeedsNew] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await login(username.trim(), password, needsNew ? newPassword : undefined)
      if (res.needsNewPassword) setNeedsNew(true)
      else onSignedIn(res.session)
    } catch (err) {
      setError(err.message || 'Sign-in failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main>
      <div className="card login">
        <h2>Sign in</h2>
        <p className="muted small">
          Residents see their own flat only. Building admins see the whole building.
          {MOCK && ' Demo mode: a username starting with "admin" opens the admin view; anything else opens resident F07.'}
        </p>
        <form onSubmit={submit}>
          <label className="field">Username
            <input type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
          </label>
          {!needsNew ? (
            <label className="field">Password
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required={!MOCK} />
            </label>
          ) : (
            <label className="field">Choose a new password (10+ characters, upper, lower, number)
              <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={10} />
            </label>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : needsNew ? 'Set password' : 'Sign in'}</button>
        </form>
      </div>
    </main>
  )
}
