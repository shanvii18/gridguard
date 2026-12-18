import { useState } from 'react'

/* "Try this in 90 seconds": a skippable checklist for a first visit to the control room.
   An item ticks when the action really finished (same live checks as the demo tools) or was opened. */

const KEY = 'gg-try-hidden'

export const TRY_ITEMS = [
  { id: 'pump_on', t: 'Switch the water pump ON', s: 'Watch the building re-plan in seconds and stay under 68 kW.', act: 'demo' },
  { id: 'inject_fault', t: 'Simulate a stuck thermostat', s: 'A red ring and an alert appear for that flat.', act: 'demo' },
  { id: 'cloud_disconnect', t: 'Cut the internet', s: 'Geysers keep their saved plans: no new peak.', act: 'demo' },
  { id: 'resident', t: 'See what a resident sees', s: 'One flat, its plan and its ready-by time.', act: 'resident' },
  { id: 'insights', t: 'Check the 100-morning benchmark', s: 'Same mornings, three strategies (modelled).', act: 'insights' },
]

export default function TryThis({ done, onDo }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === '1')
  if (hidden) return null
  const n = TRY_ITEMS.filter((i) => done[i.id]).length
  const hide = () => { localStorage.setItem(KEY, '1'); setHidden(true) }
  return (
    <section className="panel try" aria-labelledby="try-h">
      <div className="panel-head">
        <div><div className="eyebrow">First time here?</div><h2 id="try-h" style={{ marginTop: 6 }}>Try this in 90 seconds</h2></div>
        <div className="try-right"><span className="try-n">{n}/{TRY_ITEMS.length}</span><button className="btn link" onClick={hide}>Skip</button></div>
      </div>
      <ol className="try-list">
        {TRY_ITEMS.map((i, k) => (
          <li key={i.id} className={done[i.id] ? 'done' : ''}>
            <span className="try-check" aria-hidden="true">{done[i.id] ? '✓' : k + 1}</span>
            <div><b>{i.t}</b><span>{i.s}</span></div>
            <button className="btn btn-sm" onClick={() => onDo(i)} aria-label={`${i.t}: go`}>{done[i.id] ? 'Again' : 'Go'}</button>
          </li>
        ))}
      </ol>
    </section>
  )
}
