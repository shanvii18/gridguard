import { useState } from 'react'
import { api } from '../api'
import { ConfirmProvider, useConfirm } from './Confirm'
import { usePoll } from '../usePoll'
import { fmtDate, fmtDateTime, fmtTime, nextIstOccurrence, toUtcIso } from '../time'
import StatePill from './StatePill'
import { Bolt, Flame } from './icons'
import { LIVE_SECONDS } from './ActionFeed'
import { Skeleton, StateBox } from './States'
import PowerRing from './PowerRing'
import { SERIES_COLORS } from './LoadChart'
import { toast } from './Toaster'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const DAY_LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
const PRESETS = {
  once: { label: 'Just once', days: [] },
  daily: { label: 'Daily', days: DAYS },
  weekdays: { label: 'Weekdays', days: DAYS.slice(0, 5) },
  weekend: { label: 'Weekend', days: ['sat', 'sun'] },
}
const C = 4.186
// P2 Quick Warm / Full Hot: two ready-made hot-water levels (the scheduler just sees target_c)
const LEVELS = { quick: { label: 'Quick warm', target: 40, note: 'warm enough for a quick shower' },
  full: { label: 'Full hot', target: 55, note: 'a full hot tank' } }
const minutesFor = (est, target) => (est.tank_l * C * (target - est.inlet_c) / est.rated_kw) * est.loss_factor / 60

// API messages are written for developers; residents get the same meaning in plain words.
function friendly(msg = '') {
  if (msg.includes('between 5 minutes and 7 days')) return 'Pick a time at least 5 minutes from now (and within the next 7 days).'
  if (msg.includes('active requests')) return 'You already have 5 hot-water times saved. That is the most one flat can have.'
  if (msg.includes('opted out')) return 'GridGuard is switched off for your flat. Turn it on below to save hot-water times.'
  if (msg.includes('own flat')) return 'You can only see and change your own flat.'
  if (msg.includes('vacation mode')) return 'You are in vacation mode for that time. End vacation mode first.'
  if (msg.includes('away_until must be')) return 'Pick a return date in the next 30 days.'
  if (msg.includes('already has an urgent')) return 'You already asked for urgent hot water. It is first in line; one urgent request at a time.'
  return msg
}

function repeatText(days) {
  if (!days?.length) return 'Just once'
  const key = Object.keys(PRESETS).find((k) => PRESETS[k].days.join() === days.join())
  return key && key !== 'once' ? PRESETS[key].label : days.map((d) => DAY_LABEL[d]).join(', ')
}

/** Tank fill = share of this cycle's modelled energy already delivered (telemetry energy_kwh ÷ estimate). */
// The last telemetry counts as "now" only while the geyser (or simulator) keeps reporting.
// Without this, a stopped simulator left the page saying "Heating now" for hours.
function liveStatus(data) {
  const st = data.status
  if (!st?.timestamp) return null
  return (Date.now() - new Date(st.timestamp).getTime()) / 1000 <= LIVE_SECONDS ? st : null
}

function progress(data) {
  const est = data.heating_estimate
  const st = liveStatus(data)
  const segs = (data.plan?.segments || []).filter((s) => s.status !== 'cancelled')
  const now = Date.now()
  if (st?.state === 'heating' || st?.state === 'override') return Math.min(1, (st.energy_kwh || 0) / est.kwh)
  if (segs.length && segs.every((s) => new Date(s.end).getTime() <= now)) return 1
  return 0
}

// lastAt: the last heat-up ended hours ago. We do not model the tank cooling, so we say when it was heated instead of claiming it is still hot.
function Tank({ frac, inlet, target, heating, estimated, lastAt }) {
  const temp = inlet + frac * (target - inlet)
  const h = 200, top = 26
  const level = top + h * (1 - frac)
  return (
    <div className="tank-wrap">
      <svg width="150" height="260" viewBox="0 0 150 260" role="img" aria-label={lastAt ? `Tank last heated at ${fmtTime(lastAt)} IST` : `Tank about ${Math.round(frac * 100)} percent heated, roughly ${Math.round(temp)} °C`}>
        <defs>
          <linearGradient id="tk-hot" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#ff7a1a" /><stop offset=".7" stopColor="#ffad3b" /><stop offset="1" stopColor="#ffe2a0" />
          </linearGradient>
          <linearGradient id="tk-cold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1b3148" /><stop offset="1" stopColor="#10202f" /></linearGradient>
          <clipPath id="tk-clip"><rect x="35" y={top} width="80" height={h} rx="34" /></clipPath>
          <filter id="tk-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="10" /></filter>
        </defs>
        {frac > 0 && !lastAt && <rect x="35" y={level} width="80" height={top + h - level} rx="30" fill="#ff8a1f" opacity=".45" filter="url(#tk-glow)" />}
        <g clipPath="url(#tk-clip)">
          <rect x="35" y={top} width="80" height={h} fill="url(#tk-cold)" />
          <rect x="35" y={level} width="80" height={top + h - level} fill="url(#tk-hot)" opacity={lastAt ? 0.35 : 1} style={{ transition: 'all 1s ease' }} />
          {heating && <rect x="35" y={level - 3} width="80" height="6" fill="#fff" opacity=".35"><animate attributeName="opacity" values=".1;.5;.1" dur="1.6s" repeatCount="indefinite" /></rect>}
        </g>
        <rect x="35" y={top} width="80" height={h} rx="34" fill="none" stroke="#2a3646" strokeWidth="2" />
        <rect x="67" y="8" width="16" height="18" rx="3" fill="#1a2330" stroke="#2a3646" />
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="117" x2="125" y1={top + h * f} y2={top + h * f} stroke="#2a3646" />)}
        <text x="75" y={top + h + 26} textAnchor="middle" fontSize="20" fill="#e9eef4" fontFamily="var(--mono)" fontWeight="500">{lastAt ? fmtTime(lastAt) : `${Math.round(temp)}°C`}</text>
      </svg>
      <div className="tank-cap">{lastAt ? `Last heated at ${fmtTime(lastAt)} IST · target ${target} °C` : `${Math.round(frac * 100)}% heated · target ${target} °C${estimated ? ' · estimate' : ''}`}</div>
    </div>
  )
}

function Timeline({ segs, ready }) {
  const now = Date.now()
  const first = Math.min(...segs.map((s) => new Date(s.start).getTime()))
  const s1 = Math.max(new Date(ready).getTime(), ...segs.map((s) => new Date(s.end).getTime()))
  // Zoom to the heating window; include "now" only when it is within 90 min of it.
  // Otherwise start just before the heating window, so the bar fills the width.
  const s0 = now < first && first - now <= 90 * 60000 ? now : Math.min(first, Math.max(now, first - 20 * 60000))
  // Round the ends to the quarter hour so the axis reads 05:30 … 07:45, not 04:25 … 07:45.
  const Q = 15 * 60000
  const from = Math.floor((s0 - 10 * 60000) / Q) * Q, to = Math.ceil((s1 + 15 * 60000) / Q) * Q, span = to - from
  const nowVisible = now >= from && now <= to
  const pos = (t) => `${Math.max(0, Math.min(100, ((t - from) / span) * 100))}%`
  return (
    <div className="timeline" role="img" aria-label={`Heating ${segs.map((s) => `${fmtTime(s.start)} to ${fmtTime(s.end)}`).join(' and ')}, ready by ${fmtTime(ready)}`}>
      <div className="rail" />
      {segs.map((s) => (
        <div key={s.start} className={`seg ${s.status === 'infeasible' ? 'infeasible' : ''}`}
          style={{ left: pos(new Date(s.start).getTime()), width: `calc(${pos(new Date(s.end).getTime())} - ${pos(new Date(s.start).getTime())})` }} />
      ))}
      {nowVisible && <><div className="now" style={{ left: pos(now) }} /><span className="lab now-l" style={{ left: pos(now) }}>now</span></>}
      <div className="flag" style={{ left: pos(new Date(ready).getTime()) }} /><span className="lab" style={{ left: pos(new Date(ready).getTime()) }}>ready {fmtTime(ready)}</span>
      <span className="ends" style={{ left: 0 }}>{fmtTime(toUtcIso(new Date(from)))}</span>
      <span className="ends" style={{ right: 0 }}>{fmtTime(toUtcIso(new Date(to)))}</span>
    </div>
  )
}

// Scroll to the time picker and put the cursor in it (the hero's "Set a time" button).
function goToForm() {
  const el = document.querySelector('[data-tour="request-form"]')
  if (!el) return
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
  el.querySelector('input')?.focus({ preventScroll: true })
}

function Hero({ data }) {
  const plan = data.plan
  const planned = (plan?.segments || []).filter((s) => s.status !== 'cancelled')
  const next = data.requests?.[0]
  // A plan whose every window has ended, with no request left, is history: ask for the next time instead.
  const over = !next && planned.length > 0 && planned.every((s) => new Date(s.end).getTime() <= Date.now())
  const segs = over ? [] : planned
  const est = data.heating_estimate
  const frac = progress(data)
  const st = liveStatus(data)
  const heating = st?.state === 'heating'
  const optedOut = data.device.mode === 'opt_out'
  const awayUntil = data.device.away_until && new Date(data.device.away_until) > new Date() ? data.device.away_until : null
  const ready = plan?.infeasible ? plan.eta : next?.next_ready || next?.ready_by || plan?.ready_at
  const lastEnd = over ? planned[planned.length - 1].end : null
  const lastAt = !heating && lastEnd && Date.now() - new Date(lastEnd).getTime() > 3 * 3600000 ? lastEnd : null

  return (
    <section className="r-hero" data-tour="hero">
      <div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="eyebrow">Flat {data.flat_id} · {data.device.tank_l} L · {data.device.rated_kw} kW geyser</div>
          {!awayUntil && (optedOut || st) && <StatePill state={optedOut ? 'opt_out' : st.state} />}
        </div>
        {optedOut ? (
          <>
            <div className="ready">Your geyser runs<br /><em style={{ color: 'var(--cold)' }}>on its own timer.</em></div>
            <p className="lede">You have opted out of GridGuard scheduling. Switch it back on below whenever you like; the building plans around your geyser either way.</p>
          </>
        ) : awayUntil && !segs.some((x) => x.status !== 'cancelled' && new Date(x.end) > new Date()) ? (
          <>
            <div className="ready">On vacation<br /><em style={{ color: 'var(--heat)' }}>until {fmtDate(awayUntil)}.</em></div>
            <p className="lede">Your geyser stays off while you're away, so no power is wasted. Your saved times start again from {fmtTime(awayUntil)} IST that day.</p>
          </>
        ) : !segs.length ? (
          <>
            <div className="ready">{next ? <>Planning your <em style={{ color: 'var(--heat)' }}>hot water…</em></> : <>No heat-up <em style={{ color: 'var(--heat)' }}>planned yet.</em></>}</div>
            <p className="lede">{next ? 'GridGuard is fitting your request into the building budget. Your heating window appears here in a moment.' : `${over ? `Your last heat-up finished at ${fmtTime(planned[planned.length - 1].end)} IST. ` : ''}Set a ready-by time below. GridGuard decides when to switch your geyser on.`}</p>
            {!next && <button className="btn primary" style={{ marginTop: 18 }} onClick={goToForm}>Set a time</button>}
          </>
        ) : (
          <>
            <div className="ready">
              {plan.infeasible ? 'Earliest ready at' : 'Hot water ready by'}<br />
              <span className="t">{fmtTime(ready)}</span><span className="z nowrap">IST · {fmtDate(ready)}</span>
            </div>
            {plan.infeasible ? (
              <p className="lede"><span className="pill warning" style={{ marginRight: 8 }}>⚠ building at capacity</span>
                {next ? `${fmtTime(next.next_ready || next.ready_by)} was not possible: too many geysers need power at that time. ` : ''}This is the earliest time your water can be hot without overloading the building.</p>
            ) : (
              <p className="lede">
                {heating ? <><Flame style={{ width: 15, verticalAlign: -2, color: 'var(--heat)' }} /> Heating now. </> : null}
                Geyser on {segs.map((s) => `${fmtTime(s.start)}–${fmtTime(s.end)}`).join(' and ')}
                {segs.length > 1 ? ', split in two so the building stays within its power limit.' : '.'} About {Math.round(est.minutes)} min of heating, {est.kwh} units (kWh) of electricity.{est.cold_wave ? ` Cold wave today: the water comes in colder (about ${est.inlet_c} °C), so heating takes longer and starts earlier (approximate).` : ''}
              </p>
            )}
            <Timeline segs={segs} ready={ready} />
            <p className="footnote" title={`Plan version ${plan.version}`}>Saved on your geyser: even if the internet drops, it follows this plan until {fmtDateTime(plan.valid_until)}.</p>
          </>
        )}
      </div>
      <Tank frac={optedOut ? 0 : frac} inlet={est.inlet_c} target={est.target_c} heating={heating} estimated={!st} lastAt={lastAt} />
    </section>
  )
}

function Controls({ data, onChanged, flatId }) {
  const ask = useConfirm()
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const managed = data.device.mode === 'managed'
  const est = data.heating_estimate

  const away = data.device.away_until && new Date(data.device.away_until) > new Date() ? data.device.away_until : null

  async function heatNow(level) {
    if (!(await ask(`Start heating now (${level === 'quick' ? 'Quick warm, 40 °C' : 'Full hot, 55 °C'}).`))) return
    setBusy('heat')
    setErr('')
    setMsg('')
    try {
      const target = LEVELS[level].target
      const ready = new Date(Date.now() + (Math.ceil(minutesFor(est, target)) + 6) * 60000)
      ready.setSeconds(0, 0)
      // P1 urgent hot water: first in line, but still only inside the building's 68 kW budget
      await api.createRequest({ ready_by: toUtcIso(ready), target_c: target, repeat_days: [], priority: 'urgent',
        ...(flatId ? { flat_id: flatId } : {}) })
      setMsg(`${LEVELS[level].label}, urgent: you're first in line for hot water by ${fmtTime(toUtcIso(ready))}. It starts now if the building has room; otherwise you'll see the earliest time above.`)
      toast('Heat now sent')
      setTimeout(onChanged, 1200)
    } catch (e) {
      setErr(friendly(e.message))
    } finally {
      setBusy('')
    }
  }

  async function toggle() {
    if (!(await ask(managed ? 'Switch GridGuard scheduling off: the geyser goes back to its own timer.' : 'Switch GridGuard scheduling back on.'))) return
    setBusy('mode')
    setErr('')
    setMsg('')
    try {
      await api.setMode(managed ? 'opt_out' : 'managed', flatId)
      setMsg(managed ? 'Switched off. Your geyser now follows its own timer.' : 'Switched on. GridGuard is planning your next heat-up.')
      onChanged()
    } catch (e) {
      setErr(friendly(e.message))
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="panel">
      <div style={{ display: 'grid', gap: 22 }}>
        <div data-tour="heat-now">
          <div className="eyebrow">Need it sooner?</div>
          <h2 style={{ marginTop: 6 }}>Heat now</h2>
          <p className="muted small" style={{ margin: '6px 0 12px' }}>Urgent: you go first in line. It starts straight away if the building has spare power; if not, you see the earliest time it can start.</p>
          <div className="row">
            <button className="btn primary" onClick={() => heatNow('full')} disabled={!!busy || !managed || !!away}><Bolt style={{ width: 16 }} />{busy === 'heat' ? 'Asking…' : `Full hot · ~${Math.round(minutesFor(est, 55))} min`}</button>
            <button className="btn" onClick={() => heatNow('quick')} disabled={!!busy || !managed || !!away}>{`Quick warm · ~${Math.round(minutesFor(est, 40))} min`}</button>
          </div>
          <p className="tiny dim" style={{ marginTop: 8 }}>Full hot = 55 °C. Quick warm = 40 °C, ready sooner and uses less power.</p>
          {!managed && <p className="small muted" style={{ marginTop: 8 }}>Switch GridGuard on to use Heat now.</p>}
          {away && <p className="small muted" style={{ marginTop: 8 }}>You're in vacation mode. End it below to heat now.</p>}
        </div>
        <div data-tour="opt-switch">
          <div className="eyebrow">Your choice</div>
          <h2 style={{ marginTop: 6 }}>GridGuard scheduling</h2>
          <p className="muted small" style={{ margin: '6px 0 12px' }}>On: GridGuard picks a safe time to heat your water, and it is still hot when you need it. Off: your geyser uses its own timer. You can change this any time.</p>
          <label className="switch">
            <input type="checkbox" checked={managed} onChange={toggle} disabled={!!busy} />
            <span className="track" aria-hidden="true" />
            <span>{managed ? 'On · GridGuard plans my geyser' : 'Off · my geyser uses its own timer'}</span>
          </label>
        </div>
        {managed && <Vacation away={away} flatId={flatId} busy={busy} setBusy={setBusy} setMsg={setMsg} setErr={setErr} onChanged={onChanged} />}
      </div>
      {msg && <p className="ok-msg" role="status" style={{ marginTop: 12 }}>✓ {msg}</p>}
      {err && <p className="error" role="alert" style={{ marginTop: 12 }}>{err}</p>}
    </section>
  )
}

/** P2 vacation mode (D9): no heating until the date you pick; your saved times start again after. */
function Vacation({ away, flatId, busy, setBusy, setMsg, setErr, onChanged }) {
  const ask = useConfirm()
  // Tomorrow's date in IST (toISOString is UTC: just after midnight IST it would still give today)
  const tomorrow = new Date(Date.now() + 86400000 + 5.5 * 3600000).toISOString().slice(0, 10)
  const [day, setDay] = useState(tomorrow)
  async function save(until) {
    if (!(await ask(until ? `Start vacation mode until ${fmtDate(until)}: no heating until then.` : 'End vacation mode now.'))) return
    setBusy('away')
    setErr('')
    setMsg('')
    try {
      await api.setAway(until, flatId)
      setMsg(until ? `Vacation mode on. No heating until ${fmtDate(until)}, ${fmtTime(until)} IST; your saved times start again after.`
        : 'Welcome back. GridGuard is planning your next heat-up.')
      onChanged()
    } catch (e) {
      setErr(friendly(e.message))
    } finally {
      setBusy('')
    }
  }
  // "Back on" a date = that day 06:00 IST, so the morning's hot water is planned.
  const backAt = (d) => toUtcIso(new Date(`${d}T06:00:00+05:30`))
  return (
    <div data-tour="vacation">
      <div className="eyebrow">Going away?</div>
      <h2 style={{ marginTop: 6 }}>Vacation mode</h2>
      {away ? (
        <>
          <p className="muted small" style={{ margin: '6px 0 12px' }}>On until <b>{fmtDate(away)}, {fmtTime(away)} IST</b>. Your geyser stays off; your saved times start again after.</p>
          <button className="btn" onClick={() => save(null)} disabled={!!busy}>{busy === 'away' ? 'Saving…' : "I'm back · end vacation mode"}</button>
        </>
      ) : (
        <>
          <p className="muted small" style={{ margin: '6px 0 12px' }}>No heating while you're away, so no wasted power. Your saved times start again on the day you're back.</p>
          <div className="row">
            <label className="field" style={{ margin: 0 }}><span className="label">Back on</span>
              <input type="date" value={day} min={tomorrow} onChange={(e) => setDay(e.target.value)} />
            </label>
            <button className="btn" style={{ alignSelf: 'end' }} onClick={() => save(backAt(day))} disabled={!!busy || !day}>{busy === 'away' ? 'Saving…' : 'Start vacation mode'}</button>
          </div>
        </>
      )}
    </div>
  )
}

/** Saved times with a Remove button each; the scheduler then cancels what was planned for that time. */
function SavedTimes({ requests, flatId, onChanged }) {
  const ask = useConfirm()
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const remove = async (id) => {
    if (!(await ask('Remove this saved time. Its planned heat-up is cancelled.'))) return
    setBusy(id); setErr('')
    try { await api.removeRequest(id, flatId); toast('Saved time removed'); await onChanged() }
    catch { setErr('Could not remove it. Please try again.') }
    finally { setBusy('') }
  }
  return (
    <>
      <table className="data" style={{ marginTop: 10 }}>
        <thead><tr><th>Hot by</th><th>Days</th><th>How hot</th><th aria-label="Remove" /></tr></thead>
        <tbody>{requests.map((r) => (
          <tr key={r.request_id}>
            <td className="mono">{fmtTime(r.next_ready || r.ready_by)} IST</td><td>{repeatText(r.repeat_days)}</td><td>{r.target_c} °C</td>
            <td style={{ textAlign: 'right' }}>
              <button className="btn ghost btn-sm" onClick={() => remove(r.request_id)} disabled={!!busy}
                aria-label={`Remove hot water at ${fmtTime(r.next_ready || r.ready_by)}`}>{busy === r.request_id ? 'Removing…' : 'Remove'}</button>
            </td>
          </tr>
        ))}</tbody>
      </table>
      {err && <p className="error small">{err}</p>}
    </>
  )
}

function Calculator({ est, tariff }) {
  const [v, setV] = useState({ tank: est.tank_l, inlet: est.inlet_c, target: est.target_c, kw: est.rated_kw, loss: est.loss_factor })
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const n = (x) => Number(x)
  const valid = n(v.tank) > 0 && n(v.kw) > 0 && n(v.target) > n(v.inlet) && n(v.loss) >= 1
  const minutes = valid ? (n(v.tank) * C * (n(v.target) - n(v.inlet)) / n(v.kw)) * n(v.loss) / 60 : null
  const kwh = valid ? n(v.tank) * C * (n(v.target) - n(v.inlet)) / 3600 * n(v.loss) : null
  const field = (k, label, props) => (
    <label className="field"><span className="label">{label}</span><input type="number" value={v[k]} onChange={set(k)} {...props} /></label>
  )
  return (
    <details className="panel advanced">
      <summary>
        <span><span className="eyebrow">Advanced</span><span className="adv-title">Heating calculator: how long will my geyser take?</span></span>
        <span className="chev" aria-hidden="true">▾</span>
      </summary>
      <div className="panel-head" style={{ marginTop: 12 }}>
        <p className="muted small" style={{ margin: 0 }}>Try other numbers. Your saved times are not changed.</p>
        <button className="btn link" onClick={() => setV({ tank: est.tank_l, inlet: est.inlet_c, target: est.target_c, kw: est.rated_kw, loss: est.loss_factor })}>Reset to my geyser</button>
      </div>
      <div className="calc-grid">
        {field('tank', 'Tank size (litres)', { min: 5, max: 200, step: 1 })}
        {field('inlet', 'Cold water temperature (°C)', { min: 0, max: 40, step: 0.5 })}
        {field('target', 'Hot water temperature (°C)', { min: 30, max: 75, step: 1 })}
        {field('kw', 'Geyser power (kW)', { min: 0.5, max: 6, step: 0.1 })}
        {field('loss', 'Extra for heat loss (1.25 = 25 % more)', { min: 1, max: 2, step: 0.05 })}
      </div>
      <div className="calc-out">
        <div className="kpi"><div className="eyebrow">Time</div><div className="v">{minutes ? minutes.toFixed(1) : '–'}<small>min</small></div></div>
        <div className="kpi"><div className="eyebrow">Energy</div><div className="v">{kwh ? kwh.toFixed(2) : '–'}<small>units</small></div><div className="s">1 unit = 1 kWh</div></div>
        <div className="kpi"><div className="eyebrow">Cost</div><div className="v">{kwh && tariff ? inr(kwh * tariff) : '–'}</div><div className="s">{tariff ? `at ₹${tariff}/kWh (assumed)` : 'no tariff set'}</div></div>
      </div>
      <p className="footnote">"Extra for heat loss" covers heat that escapes while heating. Formula: time = litres × 4.186 × temperature rise ÷ power × heat-loss extra. An estimate from physics, not a measurement.</p>
    </details>
  )
}

const inr = (x) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x)

function RequestForm({ onCreated, disabled, flatId }) {
  const ask = useConfirm()
  const [time, setTime] = useState('07:30')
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
    if (!(await ask(`Save hot water by ${time} IST, ${target} °C (${PRESETS[preset]?.label?.toLowerCase?.() || 'selected days'}).`))) return
    setBusy(true)
    setError('')
    setMsg('')
    try {
      const ready_by = nextIstOccurrence(time)
      await api.createRequest({ ready_by, target_c: Number(target), repeat_days: days, ...(flatId ? { flat_id: flatId } : {}) })
      setMsg(`Saved. Hot water by ${time} IST from ${fmtDate(ready_by)}.`)
      toast('Saved')
      onCreated()
    } catch (err) {
      setError(friendly(err.message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel" data-tour="request-form">
      <div className="eyebrow">Smart pre-heat</div>
      <h2 style={{ marginTop: 6 }}>When do you need hot water?</h2>
      <p className="muted small" style={{ marginTop: 4 }}>You choose when you need it. GridGuard switches your geyser on at the right time.</p>
      <form onSubmit={submit} style={{ display: 'grid', gap: 16, marginTop: 14 }}>
        <label className="field"><span className="label">Ready by (IST)</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </label>
        <div className="field"><span className="label">Which days?</span>
          <div className="row">{Object.entries(PRESETS).map(([k, p]) => (
            <button type="button" key={k} className="chip" aria-pressed={preset === k} onClick={() => pickPreset(k)}>{p.label}</button>
          ))}</div>
          <div className="row">{DAYS.map((d) => (
            <button type="button" key={d} className="chip day" aria-pressed={days.includes(d)} onClick={() => toggleDay(d)}>{DAY_LABEL[d]}</button>
          ))}</div>
        </div>
        <div className="field"><span className="label">How hot? · <b className="mono" style={{ color: 'var(--heat)' }}>{target} °C</b></span>
          <div className="row">{Object.entries(LEVELS).map(([k, l]) => (
            <button type="button" key={k} className="chip" aria-pressed={Number(target) === l.target} onClick={() => setTarget(l.target)}>{l.label} · {l.target} °C</button>
          ))}</div>
          <input type="range" min="35" max="60" step="1" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Exact temperature" />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {msg && <p className="ok-msg" role="status">✓ {msg}</p>}
        <button className="btn primary" disabled={busy || disabled}>{busy ? 'Saving…' : 'Save'}</button>
        {disabled && <p className="small muted">Switch GridGuard on (above) to save hot-water times.</p>}
      </form>
    </section>
  )
}

/** `flatId` is set only when the building admin previews a flat ("View as resident"); residents use their own. */
export default function ResidentView({ name, flatId }) {
  const { data, error, loading, refresh } = usePoll(() => api.myPlan(flatId), 12000)
  const { data: metrics } = usePoll(() => api.metrics(false), 30000)
  const tariff = metrics?.limits?.tariff_inr_per_kwh

  // The building reading may be old when the live feed is paused: say so, never show it as "right now";
  // older than 2 h, the card is hidden (a resident gains nothing from an empty gauge).
  const bAt = metrics?.building?.timestamp
  const bAge = bAt ? (Date.now() - Date.parse(bAt)) / 1000 : Infinity
  const bOld = bAge > 120, bGone = bAge > 7200
  return (
    <ConfirmProvider flatId={flatId}>
    <main>
      {name && <div className="eyebrow">Good to see you, {name}</div>}
      {error && !data && (
        <StateBox title="Can't load your plan right now" onRetry={refresh}>
          Check your internet connection. Your geyser keeps its saved plan meanwhile.
        </StateBox>
      )}
      {error && data && <p className="error" role="alert">Couldn't refresh just now; showing your last plan.</p>}
      {loading && !data && !error && <Skeleton label="Loading your plan…" />}
      {data?.alert && (
        <div className="alert-box" role="alert">
          <strong>⚠ Possible geyser fault.</strong> Your geyser used much more energy than expected while still heating
          (suspected stuck thermostat). The building admin has been alerted.
        </div>
      )}
      {data && (
        <>
          {data.requests.length === 0 && data.device.mode !== 'opt_out' && (
            <ol className="howto" aria-label="How GridGuard works">
              <li><b>1</b> Tell us when you need hot water.</li>
              <li><b>2</b> GridGuard switches your geyser on at a safe time.</li>
              <li><b>3</b> Your water is hot on time, and the building never overloads.</li>
            </ol>
          )}
          <Hero data={data} />
          {/* The time picker comes straight after the hero: it is what the page asks for. */}
          <div className="grid-2">
            <div className="stack">
              <RequestForm onCreated={refresh} disabled={data.device.mode === 'opt_out'} flatId={flatId} />
              {metrics?.building && !bGone && (
                <PowerRing title={bOld ? `Your building · last reading ${fmtTime(bAt)} IST` : 'Your building right now'} budget={metrics.limits.planning_budget_kw} ceiling={metrics.limits.ceiling_kw}
                  centerLabel="kW of shared use"
                  parts={[
                    { label: 'Lifts, lights, common areas', kw: metrics.building.base_kw ?? 0, color: SERIES_COLORS.base, keep: true },
                    { label: 'Water pump', kw: metrics.building.pump_kw ?? 0, color: SERIES_COLORS.pump, keep: true },
                    { label: 'Other building loads', kw: metrics.building.other_kw ?? 0, color: '#b39ddb' },
                  ]}
                  caption="Simulated building. The spare part is what all the managed geysers share; GridGuard fits every heat-up inside it, so the building stays within budget." />
              )}
            </div>
            <div className="stack">
              <Controls data={data} onChanged={refresh} flatId={flatId} />
              <section className="panel">
                <div className="eyebrow">Recurring routine</div>
                <h2 style={{ marginTop: 6 }}>Your saved times</h2>
                {data.requests.length === 0 ? <p className="muted">Nothing saved yet. Pick a time on the left and press Save.</p> : (
                  <SavedTimes requests={data.requests} flatId={flatId} onChanged={refresh} />
                )}
              </section>
              <Calculator est={data.heating_estimate} tariff={tariff} />
            </div>
          </div>
          <p className="footnote">Simulated building with virtual geysers. Ready times are estimates from the heating model. You only ever see your own flat.</p>
        </>
      )}
    </main>
    </ConfirmProvider>
  )
}
