import { useState } from 'react'
import { api } from '../api'
import { usePoll } from '../usePoll'
import { fmtDate, fmtDateTime, fmtTime, minutesBetween, nextIstOccurrence } from '../time'
import StatePill from './StatePill'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const DAY_LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
const PRESETS = {
  once: { label: 'Just once', days: [] },
  daily: { label: 'Daily', days: DAYS },
  weekdays: { label: 'Weekdays', days: DAYS.slice(0, 5) },
  weekend: { label: 'Weekend', days: ['sat', 'sun'] },
}

function repeatText(days) {
  if (!days?.length) return 'One-off'
  const key = Object.keys(PRESETS).find((k) => PRESETS[k].days.join() === days.join())
  return key && key !== 'once' ? PRESETS[key].label : days.map((d) => DAY_LABEL[d]).join(', ')
}

function PlanCard({ data }) {
  const plan = data.plan
  const next = data.requests?.[0]
  if (!plan) {
    return (
      <div className="card">
        <h2>Your hot water</h2>
        <p className="muted">{next ? 'Scheduling your request. Your heating window will appear here shortly.' : 'No request yet. Tell us when you need hot water below.'}</p>
      </div>
    )
  }
  const segs = plan.segments
  const winStart = new Date(new Date(segs[0].start).getTime() - 15 * 60000)
  const winEnd = new Date(new Date(next?.ready_by || plan.ready_at).getTime() + 10 * 60000)
  const span = winEnd - winStart
  const pos = (iso) => `${Math.max(0, Math.min(100, ((new Date(iso) - winStart) / span) * 100))}%`
  const width = (s) => `${((new Date(s.end) - new Date(s.start)) / span) * 100}%`

  return (
    <div className="card">
      <div className="card-head">
        <h2>Your hot water</h2>
        {data.status && <StatePill state={data.status.state} />}
      </div>
      {plan.infeasible ? (
        <div className="plan-hero">
          <span className="pill warning">⚠ Building is at capacity</span>
          <span className="big">Ready by {fmtTime(plan.eta)}</span>
          <span className="muted">
            {next ? `We could not fit ${fmtTime(next.ready_by)} within the building's power budget. ` : ''}
            This is the earliest time we can have your water hot without overloading the building.
          </span>
        </div>
      ) : (
        <div className="plan-hero">
          <span className="muted">Hot water ready by</span>
          <span className="big">{fmtTime(next?.ready_by || plan.ready_at)} <span className="muted small">IST · {fmtDate(next?.ready_by || plan.ready_at)}</span></span>
          <span className="muted">
            Heating {segs.map((s) => `${fmtTime(s.start)}–${fmtTime(s.end)}`).join(' and ')}
            {segs.length > 1 && ' (split to stay within the building budget)'}
          </span>
        </div>
      )}
      <div className="timeline" role="img" aria-label={`Heating ${segs.map((s) => `${fmtTime(s.start)} to ${fmtTime(s.end)}`).join(', ')}`}>
        {segs.map((s) => (
          <div key={s.start} className={`seg ${s.status === 'infeasible' ? 'infeasible' : ''}`} style={{ left: pos(s.start), width: width(s) }} />
        ))}
        {next && <div className="ready" style={{ left: pos(next.ready_by) }} title="Ready-by" />}
      </div>
      <div className="timeline-labels"><span>{fmtTime(winStart.toISOString())}</span><span>▮ heating · │ ready-by</span><span>{fmtTime(winEnd.toISOString())}</span></div>
      <p className="footnote">Plan v{plan.version}. Your geyser keeps this schedule even if the internet drops, until {fmtDateTime(plan.valid_until)}.</p>
    </div>
  )
}

function Calculator({ est }) {
  if (!est) return null
  return (
    <div className="card">
      <h2>Heating estimate</h2>
      <div className="grid-2" style={{ marginTop: 12 }}>
        <div className="stat"><div className="label">Heating time</div><div className="value">{est.minutes}<span className="unit">min</span></div></div>
        <div className="stat"><div className="label">Energy per heat-up</div><div className="value">{est.kwh}<span className="unit">kWh</span></div></div>
      </div>
      <p className="footnote">
        {est.tank_l} L tank · {est.rated_kw} kW heater · {est.inlet_c}→{est.target_c} °C · loss factor {est.loss_factor}.
        t = m × 4.186 × ΔT ÷ P × {est.loss_factor}. Estimated from a physics model, not measured.
      </p>
    </div>
  )
}

function RequestForm({ onCreated }) {
  const [time, setTime] = useState('08:00')
  const [preset, setPreset] = useState('weekdays')
  const [days, setDays] = useState(PRESETS.weekdays.days)
  const [target, setTarget] = useState(55)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  function pickPreset(k) {
    setPreset(k)
    setDays(PRESETS[k].days)
  }
  function toggleDay(d) {
    setPreset('custom')
    setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : DAYS.filter((x) => cur.includes(x) || x === d)))
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setMsg('')
    try {
      const ready_by = nextIstOccurrence(time)
      await api.createRequest({ ready_by, target_c: Number(target), repeat_days: days })
      setMsg(`Saved. Hot water by ${time} IST from ${fmtDate(ready_by)}. GridGuard is fitting it into the building budget now.`)
      onCreated()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <h2>When do you need hot water?</h2>
      <p className="muted small">You choose when. GridGuard decides when to switch your geyser on.</p>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14, marginTop: 10 }}>
        <label className="field">Ready by (IST)
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </label>
        <div className="field">Repeat
          <div className="row">
            {Object.entries(PRESETS).map(([k, p]) => (
              <button type="button" key={k} className="chip" aria-pressed={preset === k} onClick={() => pickPreset(k)}>{p.label}</button>
            ))}
          </div>
          <div className="row">
            {DAYS.map((d) => (
              <button type="button" key={d} className="chip" aria-pressed={days.includes(d)} onClick={() => toggleDay(d)}>{DAY_LABEL[d]}</button>
            ))}
          </div>
        </div>
        <label className="field">Water temperature: {target} °C
          <input type="range" min="35" max="60" step="1" value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {msg && <p className="small" role="status">✓ {msg}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save request'}</button>
      </form>
    </div>
  )
}

export default function ResidentView() {
  const { data, error, loading, refresh } = usePoll(() => api.myPlan(), 15000)

  return (
    <main>
      {error && <p className="error" role="alert">{error}</p>}
      {loading && !data && <p className="muted">Loading your plan…</p>}
      {data?.alert && (
        <div className="alert-box" role="alert">
          <strong>⚠ Possible geyser fault.</strong> Your geyser used much more energy than expected while still heating
          (suspected stuck thermostat). The building admin has been alerted.
        </div>
      )}
      {data && (
        <>
          <div className="grid-2">
            <PlanCard data={data} />
            <Calculator est={data.heating_estimate} />
          </div>
          <div className="grid-2">
            <RequestForm onCreated={refresh} />
            <div className="card">
              <h2>Your routines</h2>
              {data.requests.length === 0 ? (
                <p className="muted">None yet.</p>
              ) : (
                <table className="data" style={{ marginTop: 8 }}>
                  <thead><tr><th>Ready by</th><th>Repeat</th><th>Temp</th></tr></thead>
                  <tbody>
                    {data.requests.map((r) => (
                      <tr key={r.request_id}><td>{fmtTime(r.ready_by)} IST</td><td>{repeatText(r.repeat_days)}</td><td>{r.target_c} °C</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="footnote" style={{ marginTop: 12 }}>
                Simulated building with virtual geysers. Ready times are estimates from the heating model.
              </p>
            </div>
          </div>
        </>
      )}
    </main>
  )
}
