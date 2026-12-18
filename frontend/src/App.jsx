import { useEffect, useState } from 'react'
import { exitDemo, MOCK, PUBLIC_DEMO } from './config'
import { currentSession, logout } from './auth'
import AuthScreen from './components/AuthScreen'
import Pending from './components/Pending'
import ResidentView from './components/ResidentView'
import AdminView from './components/AdminView'
import { Logo } from './components/icons'
import Tour, { tourSeen } from './components/Tour'
import Toaster from './components/Toaster'
import { ErrorBoundary, NotFound } from './components/ErrorPages'

const KNOWN_PATHS = ['/', '/index.html']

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
  const [open, setOpen] = useState(false)
  useEffect(() => setText(flat), [flat])
  const q = text.trim().toUpperCase().replace(/^F?0*/, '')
  const matches = (f) => !open || q === '' || text.toUpperCase() === flat || f.slice(1).replace(/^0/, '').startsWith(q) || f.startsWith(text.trim().toUpperCase())
  function pick(f) { setFlat(f); setText(f); setOpen(false) }
  function commit(v) { const f = normFlat(v); if (f) pick(f); else { setText(flat); setOpen(false) } }
  return (
    <div className="fpick" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) commit(text) }}>
      <input className="flat-search" value={text} aria-label="Flat to view (type a number, e.g. 7)" aria-expanded={open}
        aria-controls="fpick-pop" role="combobox" placeholder="F07" autoComplete="off"
        onFocus={(e) => { setOpen(true); e.target.select() }}
        onClick={() => setOpen(true)}
        onChange={(e) => { setText(e.target.value); setOpen(true) }}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(e.currentTarget.value); if (e.key === 'Escape') { setText(flat); setOpen(false) } }} />
      {open && (
        <div className="fpick-pop" id="fpick-pop" role="listbox" aria-label="Flats">
          <p className="hint">Pick a flat, or type its number</p>
          {FLATS.map((f) => (
            <button key={f} type="button" role="option" aria-selected={f === flat} tabIndex={-1}
              className={`${f === flat ? 'cur' : ''} ${matches(f) ? '' : 'miss'}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(f)}>{f}</button>
          ))}
        </div>
      )}
    </div>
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
    if (PUBLIC_DEMO) { exitDemo(); return }
    await logout()
    setView('admin')
    setSession(null)
  }

  return (
    <>
      {PUBLIC_DEMO ? (
        <div className="banner-mock banner-demo" role="status">
          <span>Demo with sample data · not the live building</span>
          <button type="button" className="btn ghost sm" onClick={exitDemo}>Exit demo</button>
        </div>
      ) : MOCK && (
        <div className="banner-mock" role="status">
          DEMO DATA · NOT CONNECTED TO AWS · ALL FIGURES ON THIS SCREEN ARE PLACEHOLDERS
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <Logo />
          <span className="word">Grid<em>Guard</em></span>
        </div>
        {session === null && (
          <nav className="top-nav" aria-label="Main">
            <a href="#how">How it works</a><a href="#screens">Product</a><a href="#buildings">For buildings</a><a href="#safety">Safety</a>
            <a href="#auth-card" className="nav-cta">Sign in</a>
          </nav>
        )}
        <div className="right">
          {session && <Clock />}
          {session?.role === 'admin' && <ViewSwitch view={view} setView={setView} flat={asFlat} setFlat={setAsFlat} />}
          {session && (
            <>
              <span className="chip-role">
                <span className="live-dot" aria-hidden="true" />
                {session.role === 'admin' ? 'Building admin' : session.role === 'resident' ? `Flat ${session.flatId}` : 'Awaiting approval'}
              </span>
              {tourKind && <button className="btn ghost help-btn" onClick={() => setTourOpen(true)} title="Show the step-by-step guide again"><span className="help-long">How to use</span><span className="help-short">Help</span></button>}
              <button className="btn ghost" onClick={onLogout}>Sign out</button>
            </>
          )}
        </div>
      </header>
      <ErrorBoundary>
      {!KNOWN_PATHS.includes(window.location.pathname) ? (
        <NotFound />
      ) : session === undefined ? (
        <main><p className="muted">Loading…</p></main>
      ) : !session ? (
        <AuthScreen onSignedIn={setSession} />
      ) : session.role === 'admin' && view === 'resident' ? (
        <>
          <div className="preview-note" role="status">Admin preview · flat <b className="mono">{asFlat}</b> exactly as its resident sees it. Changes here are real for that flat.</div>
          <ResidentView key={asFlat} flatId={asFlat} />
        </>
      ) : session.role === 'admin' ? (
        <AdminView onResidentView={() => setView('resident')} />
      ) : session.role === 'resident' && session.flatId ? (
        <ResidentView flatId={session.flatId} name={session.name} />
      ) : (
        <Pending session={session} onApproved={setSession} />
      )}
      </ErrorBoundary>
      <Toaster />
      {tourOpen && tourKind && <Tour key={tourKind} kind={tourKind} onClose={() => setTourOpen(false)} />}
    </>
  )
}
