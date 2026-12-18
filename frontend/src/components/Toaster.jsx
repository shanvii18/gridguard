// Small toast messages ("Saved", "Removed"). Any component calls toast('…'); <Toaster/> shows them.
import { useEffect, useState } from 'react'

const listeners = new Set()
let nextId = 1

export function toast(text, kind = 'ok') {
  const t = { id: nextId++, text, kind }
  listeners.forEach((fn) => fn(t))
}

export default function Toaster() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const on = (t) => {
      setItems((xs) => [...xs.slice(-2), t])
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), 3600)
    }
    listeners.add(on)
    return () => listeners.delete(on)
  }, [])
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span className="toast-dot" aria-hidden="true" />{t.text}
        </div>
      ))}
    </div>
  )
}
