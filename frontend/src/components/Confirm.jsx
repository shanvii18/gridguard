import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

/**
 * Confirm step for the admin's "Resident view" preview: every change there is real for that flat,
 * so it is confirmed first. Residents changing their own flat are never asked (ask() resolves true).
 */
const Ctx = createContext(async () => true)
export const useConfirm = () => useContext(Ctx)

export function ConfirmProvider({ flatId, children }) {
  const [q, setQ] = useState(null)
  const ok = useRef(null)
  const ask = useCallback((what) => (flatId ? new Promise((res) => setQ({ what, res })) : Promise.resolve(true)), [flatId])
  const close = (v) => { q?.res(v); setQ(null) }
  useEffect(() => {
    if (!q) return undefined
    ok.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') close(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <Ctx.Provider value={ask}>
      {children}
      {q && (
        <div className="modal-back" onClick={() => close(false)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="cf-t" aria-describedby="cf-d" onClick={(e) => e.stopPropagation()}>
            <h3 id="cf-t">Change flat {flatId} for its resident?</h3>
            <p id="cf-d">{q.what}</p>
            <p className="muted small">You are previewing this flat as its resident sees it. This is a real change for {flatId}.</p>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="btn ghost" onClick={() => close(false)}>Cancel</button>
              <button className="btn primary" ref={ok} onClick={() => close(true)}>Yes, change {flatId}</button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  )
}
