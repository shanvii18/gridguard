import { useEffect, useState } from 'react'
import { MOCK } from './config'
import { currentSession, logout } from './auth'
import Login from './components/Login'
import ResidentView from './components/ResidentView'
import AdminView from './components/AdminView'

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
          DEMO DATA: not connected to AWS. All figures on this screen are placeholders.
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <h1>GridGuard</h1>
          <span className="tag">Hot water on time. A building within its power budget.</span>
        </div>
        {session && (
          <div className="who">
            <span className="muted">
              {session.role === 'admin' ? 'Building admin' : `Resident · Flat ${session.flatId}`}
            </span>
            <button className="btn" onClick={onLogout}>Sign out</button>
          </div>
        )}
      </header>
      {session === undefined ? (
        <main><p className="muted">Loading…</p></main>
      ) : !session ? (
        <Login onSignedIn={setSession} />
      ) : session.role === 'admin' ? (
        <AdminView />
      ) : session.role === 'resident' && session.flatId ? (
        <ResidentView flatId={session.flatId} />
      ) : (
        <main>
          <div className="card">
            <h2>No access yet</h2>
            <p className="muted">Your account is not linked to a flat. Ask the building admin to assign one.</p>
          </div>
        </main>
      )}
    </>
  )
}
