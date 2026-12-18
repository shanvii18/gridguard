import { useEffect, useState } from 'react'
import { MOCK } from './config'
import { currentSession, logout } from './auth'
import AuthScreen from './components/AuthScreen'
import Pending from './components/Pending'
import ResidentView from './components/ResidentView'
import AdminView from './components/AdminView'
import { Logo } from './components/icons'
import Tour, { tourSeen } from './components/Tour'

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const t = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })
  const d = now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })
  return <span className="clock" aria-label={`Time in India ${t}`}>{d} · <b>{t}</b> IST</span>
}

const FLATS = Array.from({ length: 50 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`)

/** Admin-only switch: the control room, or any flat exactly as its resident sees it (for reviews and the demo). */
/** "7", "f7", "F07" all mean F07. Returns null if it is not F01–F50. */
export function normFlat(v) {
  const m = String(v).trim().toUpperCase().match(/^F?0*(\d{1,2})$/)
  if (!m) return null
  const n = Number(m[1])
  return n >= 1 && n <= 50 ? `F${String(n).padStart(2, '0')}` : null
}

function FlatSearch({ flat, setFlat }) {
  const [text, setText] = useState(flat)
  useEffect(() => setText(flat), [flat])
  function commit(v) { const f = normFlat(v); if (f) setFlat(f); else setText(flat) }
  return (
    <>
      <input className="flat-search" list="flat-list" value={text} aria-label="Flat to view (type a number, e.g. 7)"
        placeholder="F07" inputMode="text" autoComplete="off"
        onChange={(e) => { setText(e.target.value); if (/^F\d\d$/i.test(e.target.value.trim())) commit(e.target.value) }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(e.currentTarget.value) }} />
      <datalist id="flat-list">{FLATS.map((f) => <option key={f} value={f} />)}</datalist>
    </>
  )
}

function ViewSwitch({ view, setView, flat, setFlat }) {
  return (
    <div className="view-switch" role="group" aria-label="Choose view" data-tour="view-switch">
      <button type="button" className="chip" aria-pressed={view === 'admin'} onClick={() => setView('admin')}>Control room</button>
      <button type="button" className="chip" aria-pressed={view === 'resident'} onClick={() => setView('resident')}>Resident view</button>
      {view === 'resident' && (
        <FlatSearch flat={flat} setFlat={setFlat} />
      )}
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(undefined) // undefined = loading
  const [view, setView] = useState('admin')          // admin only: 'admin' | 'resident'
  const [asFlat, setAsFlat] = useState('F07')
  const [tourOpen, setTourOpen] = useState(false)
  // Which guide fits the screen on show: the control room, or a resident page (also an admin's preview of one).
  const tourKind = session?.role === 'admin' ? (view === 'admin' ? 'admin' : 'resident')
    : session?.role === 'resident' && session.flatId ? 'resident' : null
  useEffect(() => { if (tourKind && !tourSeen(tourKind)) setTourOpen(true) }, [tourKind])

  useEffect(() => {
    currentSession().then(setSession)
  }, [])

  async function onLogout() {
    await logout()
    setView('admin')
    setSession(null)
  }

  return (
    <>
      {MOCK && (
        <div className="banner-mock" role="status">
          DEMO DATA · NOT CONNECTED TO AWS · ALL FIGURES ON THIS SCREEN ARE PLACEHOLDERS
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <Logo />
          <span className="word">Grid<em>Guard</em></span>
        </div>
        <div className="right">
          <Clock />
          {session?.role === 'admin' && <ViewSwitch view={view} setView={setView} flat={asFlat} setFlat={setAsFlat} />}
          {session && (
            <>
              <span className="chip-role">
                <span className="live-dot" aria-hidden="true" />
                {session.role === 'admin' ? 'Building admin' : session.role === 'resident' ? `Flat ${session.flatId}` : 'Awaiting approval'}
              </span>
              {tourKind && <button className="btn ghost help-btn" onClick={() => setTourOpen(true)} aria-label="Show the guide" title="Show the guide">?</button>}
              <button className="btn ghost" onClick={onLogout}>Sign out</button>
            </>
          )}
        </div>
      </header>
      {session === undefined ? (
        <main><p className="muted">Loading…</p></main>
      ) : !session ? (
        <AuthScreen onSignedIn={setSession} />
      ) : session.role === 'admin' && view === 'resident' ? (
        <>
          <div className="preview-note" role="status">Admin preview · flat <b className="mono">{asFlat}</b> exactly as its resident sees it. Changes here are real for that flat.</div>
          <ResidentView key={asFlat} flatId={asFlat} />
        </>
      ) : session.role === 'admin' ? (
        <AdminView />
      ) : session.role === 'resident' && session.flatId ? (
        <ResidentView flatId={session.flatId} name={session.name} />
      ) : (
        <Pending session={session} onApproved={setSession} />
      )}
      {tourOpen && tourKind && <Tour key={tourKind} kind={tourKind} onClose={() => setTourOpen(false)} />}
    </>
  )
}
