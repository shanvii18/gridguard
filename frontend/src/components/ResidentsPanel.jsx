import { useState } from 'react'
import { api } from '../api'
import { usePoll } from '../usePoll'
import { fmtDateTime } from '../time'

const FLATS = Array.from({ length: 50 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`)

/** D5: admin confirms new residents and assigns their flat. Passwords are never shown (Cognito keeps only a hash). */
export default function ResidentsPanel() {
  const { data, error, refresh } = usePoll(() => api.residents(), 30000)
  const [flatFor, setFlatFor] = useState({})
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  async function act(u, action) {
    setBusy(u.username + action)
    setMsg('')
    try {
      await api.residentAction(u.username, action, action === 'approve' ? flatFor[u.username] || u.requested_flat : undefined)
      setMsg(action === 'approve' ? `${u.name} can now sign in to ${flatFor[u.username] || u.requested_flat}.`
        : action === 'reject' ? `Sign-up from ${u.email} removed.` : `Password reset email sent to ${u.email}.`)
      refresh()
    } catch (e) {
      setMsg(e.message)
    } finally {
      setBusy('')
    }
  }

  const pending = data?.pending || []
  const residents = data?.residents || []
  return (
    <section className="panel">
      <div className="panel-head">
        <div><div className="eyebrow">Amazon Cognito</div><h2 style={{ marginTop: 6 }}>Residents</h2>
          <div className="sub">Residents get their flat as soon as they sign up. Only a sign-up whose flat could not be set waits here for you.</div></div>
        {pending.length > 0 ? <span className="pill heat">{pending.length} waiting</span> : <span className="pill">{residents.length} active</span>}
      </div>
      {error && <p className="error">{error}</p>}
      {pending.map((u) => (
        <div className="person" key={u.username}>
          <div>
            <div className="who">{u.name || u.email}</div>
            <div className="meta">{u.email}{u.email_verified ? ' ✓' : ' (unverified)'} · asked for {u.requested_flat || '–'} · {fmtDateTime(u.created_at)}</div>
          </div>
          <div className="row">
            <select aria-label={`Flat for ${u.name}`} value={flatFor[u.username] || u.requested_flat || ''} onChange={(e) => setFlatFor({ ...flatFor, [u.username]: e.target.value })}>
              {FLATS.map((f) => <option key={f}>{f}</option>)}
            </select>
            <button className="btn primary" disabled={!!busy} onClick={() => act(u, 'approve')}>Approve</button>
            <button className="btn danger" disabled={!!busy} onClick={() => act(u, 'reject')}>Reject</button>
          </div>
        </div>
      ))}
      {pending.length === 0 && <p className="muted small">No sign-ups waiting.</p>}
      {residents.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>Active residents ({residents.length})</summary>
          {residents.map((u) => (
            <div className="person" key={u.username}>
              <div><div className="who">{u.name} <span className="mono dim">· {u.flat_id}</span></div><div className="meta">{u.email}</div></div>
              <button className="btn ghost" disabled={!!busy} onClick={() => act(u, 'reset_password')}>Send password reset</button>
            </div>
          ))}
        </details>
      )}
      {msg && <p className="ok-msg" role="status" style={{ marginTop: 10 }}>{msg}</p>}
      <p className="footnote">Passwords are stored only as a hash by Amazon Cognito. Nobody can view them; use “Send password reset” instead.</p>
    </section>
  )
}
