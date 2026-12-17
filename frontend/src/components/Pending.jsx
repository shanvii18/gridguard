import { useState } from 'react'
import { currentSession } from '../auth'
import { Hourglass } from './icons'

/** D5: signed up + email confirmed, waiting for the building admin to confirm the flat. No data access yet. */
export default function Pending({ session, onApproved }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function check() {
    setBusy(true)
    setMsg('')
    const s = await currentSession({ refresh: true })
    setBusy(false)
    if (s?.role) onApproved(s)
    else setMsg('Not approved yet. You can close this page; your account is saved.')
  }

  return (
    <main>
      <div className="pending panel" style={{ padding: 40 }}>
        <div className="steps" aria-hidden="true"><span className="on" /><span className="on" /><span className="on" style={{ opacity: .4 }} /></div>
        <span style={{ color: 'var(--heat)' }}><Hourglass style={{ width: 40, height: 40 }} /></span>
        <h2>Almost there{session.name ? `, ${session.name}` : ''}.</h2>
        <p className="muted" style={{ fontSize: 16 }}>
          Your email is confirmed. The building admin now checks that you live in
          {session.requestedFlat ? <b className="mono"> {session.requestedFlat}</b> : ' your flat'} and switches on your access.
          Until then nobody can see or change your flat's hot water from this account.
        </p>
        <button className="btn primary" onClick={check} disabled={busy} style={{ marginTop: 10 }}>{busy ? 'Checking…' : 'Check again'}</button>
        {msg && <p className="muted small" role="status" style={{ marginTop: 14 }}>{msg}</p>}
      </div>
    </main>
  )
}
