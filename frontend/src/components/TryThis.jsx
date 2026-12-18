import { useState } from 'react'

/* "Try this in 90 seconds": a skippable checklist for a first visit to the control room.
   One thin line by default (Manas, Dec 18): tap it to open the five steps, so the building stays near the top.
   An item ticks when the action really finished (same live checks as the demo tools) or was opened. */

const KEY = 'gg-try-hidden'

export const TRY_ITEMS = [
  { id: 'pump_on', live: true, t: 'Switch the water pump ON', s: 'Watch the building re-plan in seconds and stay under 68 kW.', act: 'demo' },
  { id: 'inject_fault', live: true, t: 'Simulate a stuck thermostat', s: 'A red ring and an alert appear for that flat.', act: 'demo' },
  { id: 'cloud_disconnect', live: true, t: 'Cut the internet', s: 'Geysers keep their saved plans: no new peak.', act: 'demo' },
  { id: 'resident', t: 'See what a resident sees', s: 'One flat, its plan and its ready-by time.', act: 'resident' },
  { id: 'insights', t: 'Check the 100-morning benchmark', s: 'Same mornings, three strategies (modelled).', act: 'insights' },
]

export default function TryThis({ done, onDo, paused = false }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === '1')
  const [open, setOpen] = useState(false)
  if (hidden) return null
  const n = TRY_ITEMS.filter((i) => done[i.id]).length
  const hide = () => { localStorage.setItem(KEY, '1'); setHidden(true) }
  return (
    <section className="try-line" aria-label="Try this in 90 seconds">
      <div className="try-bar">
        <button className="try-toggle" aria-expanded={open} aria-controls="try-steps" onClick={() => setOpen((o) => !o)}>
          <svg className={`try-arrow ${open ? 'open' : ''}`} viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          <b>Try this in 90 seconds</b>
          <span className="try-hint">· {TRY_ITEMS.length} steps</span>
        </button>
        <span className="try-n">{n}/{TRY_ITEMS.length}</span>
        <button className="btn link" onClick={hide}>Skip</button>
      </div>
      {open && (
        <ol className="try-list" id="try-steps">
          {TRY_ITEMS.map((i, k) => (
            <li key={i.id} className={done[i.id] ? 'done' : ''}>
              <span className="try-check" aria-hidden="true">{done[i.id] ? '✓' : k + 1}</span>
              <div>
                <b>{i.t}</b><span>{i.s}</span>
                {paused && i.live && <em className="try-needs">Needs the live feed</em>}
              </div>
              <button className="btn btn-sm" onClick={() => onDo(i)} aria-label={`${i.t}: go`}>{done[i.id] ? 'Again' : 'Go'}</button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
