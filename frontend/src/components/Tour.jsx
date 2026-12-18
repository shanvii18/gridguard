import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * First-visit guide ("coach marks"): one highlighted part of the page at a time, with a short note and
 * "Got it". Shown once per browser (localStorage); the "How to use" button in the header opens it again.
 * Targets are elements marked with data-tour="…"; a step whose target is not on the page is skipped.
 */
export const TOURS = {
  resident: [
    { target: 'request-form', title: 'Tell us when you need hot water',
      text: 'Pick a time and the days, then press Save. That is all you need to do.' },
    { target: 'hero', title: 'Your plan',
      text: 'This card shows when your geyser will switch on and when your water will be hot.' },
    { target: 'heat-now', title: 'Need it sooner?',
      text: 'Heat now starts straight away if the building has spare power. If not, it shows the earliest time.' },
    { target: 'opt-switch', title: 'Your choice',
      text: 'Switch GridGuard off and your geyser uses its own timer. You can switch it back on any time.' },
  ],
  admin: [
    { target: 'tower', title: 'Your building',
      text: 'Each window is one flat\'s geyser. Bright orange = heating now, cream = hot water ready, orange line = heats in the next slot, brown = delayed, red-orange pulse = manual override, red = suspected fault. Click a window to pick that flat.' },
    { target: 'load', title: 'Building load',
      text: 'The power the building uses right now. GridGuard keeps it under the 68 kW budget; 72 kW is what the supply can safely give.' },
    { target: 'demo', title: 'Try it',
      text: 'These demo buttons act on the simulated building. Start the water pump, make a geyser faulty or cut the internet, and watch GridGuard react.' },
    { target: 'comparison', title: 'The proof',
      text: 'The same 100 mornings run three ways: no control, individual timers, and GridGuard.' },
    { target: 'view-switch', title: 'See what residents see',
      text: 'Resident view shows any flat exactly as its resident sees it.' },
  ],
}

const KEY = (kind) => `gridguard-tour-${kind}-v1`
export function tourSeen(kind) {
  try { return localStorage.getItem(KEY(kind)) === 'done' } catch { return true }   // private mode: never nag
}
function markSeen(kind) {
  try { localStorage.setItem(KEY(kind), 'done') } catch { /* private mode */ }
}

const find = (target) => document.querySelector(`[data-tour="${target}"]`)
const HEADER = 96      // keep the highlighted part clear of the sticky header
const CARD_H = 190     // room the note needs below the highlight before it moves to the bottom of the screen

export default function Tour({ kind, onClose }) {
  const steps = TOURS[kind] || []
  const [i, setI] = useState(0)
  const [rect, setRect] = useState(null)
  const gotIt = useRef(null)
  const step = steps[i]

  const finish = useCallback(() => { markSeen(kind); onClose() }, [kind, onClose])
  const next = useCallback(() => { if (i + 1 < steps.length) setI(i + 1); else finish() }, [i, steps.length, finish])

  // Bring the current target into view; wait for it while the page is still loading, skip it if it never appears.
  useEffect(() => {
    if (!step) return undefined
    let tries = 0
    setRect(null)
    const id = setInterval(() => {
      const el = find(step.target)
      if (el) {
        clearInterval(id)
        const top = el.getBoundingClientRect().top + window.scrollY - HEADER
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
        setTimeout(() => setRect(el.getBoundingClientRect()), 350)
      } else if (++tries > 20) {   // ~5 s
        clearInterval(id)
        next()
      }
    }, 250)
    return () => clearInterval(id)
  }, [step, next])

  // Follow the target while the page scrolls, resizes or re-renders.
  useLayoutEffect(() => {
    if (!step) return undefined
    const update = () => { const el = find(step.target); if (el) setRect(el.getBoundingClientRect()) }
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    const id = setInterval(update, 500)   // the page refreshes its data while the guide is open; follow layout shifts
    return () => { clearInterval(id); window.removeEventListener('scroll', update); window.removeEventListener('resize', update) }
  }, [step])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') finish() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [finish])

  useEffect(() => { if (rect) gotIt.current?.focus({ preventScroll: true }) }, [rect])

  if (!step) return null
  const pad = 6
  const vh = window.innerHeight
  const below = rect && vh - rect.bottom - pad >= CARD_H
  const phone = window.innerWidth < 640
  const cardStyle = !rect ? { left: 16, right: 16, bottom: 16 }
    : below && !phone
      ? { top: rect.bottom + pad + 10, left: Math.max(16, Math.min(rect.left, window.innerWidth - 356)) }
      : { left: 16, right: 16, bottom: 16, ...(phone ? {} : { maxWidth: 380, right: 'auto' }) }

  return (
    <>
      <div className="tour-block" onClick={(e) => e.stopPropagation()} />
      {rect && (
        <div className="tour-hl" aria-hidden="true"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      )}
      <div className="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" style={cardStyle}>
        <div className="tour-count">{i + 1} of {steps.length}</div>
        <h3 id="tour-title">{step.title}</h3>
        <p>{step.text}</p>
        <div className="tour-actions">
          <button type="button" className="btn link" onClick={finish}>Skip guide</button>
          <div className="row" style={{ gap: 8 }}>
            {i > 0 && <button type="button" className="btn ghost" onClick={() => setI(i - 1)}>Back</button>}
            <button type="button" ref={gotIt} className="btn primary" onClick={next}>{i + 1 < steps.length ? 'Got it' : 'Done'}</button>
          </div>
        </div>
      </div>
    </>
  )
}
