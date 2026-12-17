import { useEffect, useState } from 'react'
import { MOCK } from './config'
import { currentSession, logout } from './auth'
import AuthScreen from './components/AuthScreen'
import Pending from './components/Pending'
import ResidentView from './components/ResidentView'
import AdminView from './components/AdminView'
import { Logo } from './components/icons'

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

export default function App() {
  const [session, setSession] = useState(undefined) // undefined = loading

  useEffect(() => {
    currentSession().then(setSession)
  }, [])

  async function onLogout() {
    await logout()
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
          {session && (
            <>
              <span className="chip-role">
                <span className="live-dot" aria-hidden="true" />
                {session.role === 'admin' ? 'Building admin' : session.role === 'resident' ? `Flat ${session.flatId}` : 'Awaiting approval'}
              </span>
              <button className="btn ghost" onClick={onLogout}>Sign out</button>
            </>
          )}
        </div>
      </header>
      {session === undefined ? (
        <main><p className="muted">Loading…</p></main>
      ) : !session ? (
        <AuthScreen onSignedIn={setSession} />
      ) : session.role === 'admin' ? (
        <AdminView />
      ) : session.role === 'resident' && session.flatId ? (
        <ResidentView flatId={session.flatId} name={session.name} />
      ) : (
        <Pending session={session} onApproved={setSession} />
      )}
    </>
  )
}
