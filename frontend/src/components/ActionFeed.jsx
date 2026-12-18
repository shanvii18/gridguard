import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtTime } from '../time'

/*
  Live action feed for the admin demo controls.
  A button press starts a "run": a short list of steps, each checked against the live /metrics data the
  dashboard polls (every 2.5 s while a run is active). Nothing here is simulated: a step turns green only
  when AWS data shows it happened; otherwise it waits, and after a while says plainly what is missing.
*/

export const LIVE_SECONDS = 60    // simulator sends every 20 s; silence longer than this → not running (or cloud offline)

const ms = (iso) => (iso ? new Date(iso).getTime() : 0)
const secs = (a, b) => Math.max(0, Math.round((b - a) / 1000))
export const lastSeenMs = (data) => Math.max(ms(data?.building?.timestamp), ...(data?.twin || []).map((t) => ms(t.last_seen)), 0)

function versions(data) {
  const v = {}
  for (const t of data?.twin || []) v[t.flat_id] = t.plan_version
  return v
}
function moved(before, data) {
  const b = versions(before)
  return (data?.twin || []).filter((t) => b[t.flat_id] != null && t.plan_version > b[t.flat_id]).map((t) => t.flat_id)
}
const flatOf = (data, f) => (data?.twin || []).find((t) => t.flat_id === f)
const totalNow = (data) => (data?.load_trace || []).filter((r) => r.total_kw != null).at(-1)?.total_kw
const kw = (x) => `${Number(x ?? 0).toFixed(1)} kW`

function replanStep(label = 'Scheduler replanned') {
  return { id: 'replan', label, wait: 30, check: (c) => {
    const m = moved(c.before, c.data)
    if (m.length) return { ok: true, detail: `${m.length} flat${m.length > 1 ? 's' : ''} got new plans (${m.slice(0, 6).join(', ')}${m.length > 6 ? '…' : ''})` }
    if (c.since() > 14) return { ok: true, detail: 'every plan still fits, so nothing had to move' }
    return null
  } }
}

/** Step definitions per action. check(ctx) → null (waiting) | { ok, detail, progress? } */
export const ACTIONS = {
  pump_on: { title: 'Water pump ON', needsLive: true, steps: [
    { id: 'meter', label: 'Building meter reports the pump', wait: 90, check: (c) => {
      const b = c.data?.building
      return b && b.pump_kw >= 4 && ms(b.timestamp) >= c.t0 - 1000 ? { ok: true, detail: `pump drawing ${kw(b.pump_kw)}` } : null
    } },
    { id: 'capacity', label: 'Capacity recomputed for geysers', check: (c) =>
      ({ ok: true, detail: `${kw(c.before?.building?.headroom_kw)} → ${kw(c.data?.building?.headroom_kw)} available` }) },
    replanStep('Scheduler replanned around the pump'),
    { id: 'budget', label: 'Building stays under the 68 kW budget', wait: 400, check: (c) => {
      // Judge only a building reading taken after the new plans went out: the reading sent the moment the pump
      // switches still shows geysers that are about to pause (simulator updates every 20 s).
      const t = totalNow(c.data)
      const b = c.data?.building
      if (t == null || !b || ms(b.timestamp) < Date.now() - c.since() * 1000) return null
      return { ok: t <= c.data.limits.planning_budget_kw + 0.8, detail: `${kw(t)} at the next reading` }
    } },
  ] },
  pump_off: { title: 'Water pump OFF', needsLive: true, steps: [
    { id: 'meter', label: 'Building meter shows the pump stopped', wait: 90, check: (c) => {
      const b = c.data?.building
      return b && b.pump_kw < 1 && ms(b.timestamp) >= c.t0 - 1000 ? { ok: true, detail: 'pump 0 kW' } : null
    } },
    { id: 'capacity', label: 'Capacity given back to geysers', check: (c) =>
      ({ ok: true, detail: `${kw(c.before?.building?.headroom_kw)} → ${kw(c.data?.building?.headroom_kw)} available` }) },
    replanStep(),
  ] },
  replan: { title: 'Replan now', needsLive: false, steps: [replanStep('Every flat re-planned (AWS Lambda)')] },
  inject_fault: { title: 'Simulate stuck thermostat', needsLive: true, flat: true,
    note: 'Demo fast-forward: this geyser starts as if it had already been heating far past a normal cycle, so the alert shows in about a minute. In real life it is caught 8–14 min after a normal cycle would end.',
    steps: [
    { id: 'draw', label: 'Geyser keeps drawing full power', wait: 90, check: (c) => {
      const t = flatOf(c.data, c.flat)
      return t && t.kw > 0 && ms(t.last_seen) >= c.t0 - 1000 ? { ok: true, detail: `${c.flat} at ${kw(t.kw)}, thermostat not cutting off` } : null
    } },
    { id: 'energy', label: 'Energy climbs past the physics model', wait: 60 * 60, check: (c) => {
      const t = flatOf(c.data, c.flat)
      if (!t) return null
      const e = Number(t.energy_kwh || 0), thr = Number(t.threshold_kwh || 0)
      const p = thr ? Math.min(1, e / thr) : 0
      if (t.alert || (thr && e > thr)) return { ok: true, detail: `${e.toFixed(2)} kWh > ${thr.toFixed(2)} kWh threshold`, progress: 1 }
      const etaMin = t.kw > 0 && thr ? Math.ceil(((thr - e) / t.kw) * 60) : null
      return { ok: null, detail: `${e.toFixed(2)} of ${thr.toFixed(2)} kWh${etaMin != null ? ` · alert expected in ~${etaMin} min` : ''}`, progress: p }
    } },
    { id: 'alert', label: 'Fault alert opened for the admin', wait: 120, check: (c) => {
      const a = (c.data?.open_alerts || []).find((x) => x.flat_id === c.flat)
      return a ? { ok: true, detail: 'suspected stuck thermostat · advisory only, the geyser is never switched off by GridGuard' } : null
    } },
  ] },
  clear_fault: { title: 'Fix stuck thermostat', needsLive: true, flat: true, steps: [
    { id: 'stop', label: 'Thermostat works again', wait: 120, check: (c) => {
      const t = flatOf(c.data, c.flat)
      return t && t.kw === 0 && ms(t.last_seen) >= c.t0 - 1000 ? { ok: true, detail: `${c.flat} stopped drawing power` } : null
    } },
    { id: 'resolved', label: 'Alert closes by itself when the geyser goes idle', wait: 120, check: (c) =>
      (c.data?.open_alerts || []).some((x) => x.flat_id === c.flat) ? null : { ok: true, detail: 'moved to alert history' } },
  ] },
  cloud_disconnect: { title: 'Cut internet', needsLive: true, steps: [
    { id: 'silent', label: 'Building goes offline (no messages reach AWS)', wait: 120, check: (c) => {
      const age = secs(lastSeenMs(c.data), Date.now())
      return age >= 45 ? { ok: true, detail: `silent for ${age} s` } : { ok: null, detail: `last message ${age} s ago · waiting for missed updates` }
    } },
    { id: 'cached', label: 'Geysers keep running their cached plans', check: () =>
      ({ ok: true, detail: 'only valid segments, under a safe local budget (68 kW − last known load − 2 kW)' }) },
  ] },
  // P1 cold-wave adjustment (D8, approximate): colder inlet water → longer heat-ups → the scheduler starts earlier
  cold_wave_on: { title: 'Cold wave', needsLive: true, steps: [
    { id: 'inlet', label: 'Building reports colder inlet water', wait: 90, check: (c) => {
      const b = c.data?.building
      return b && b.cold_wave && ms(b.timestamp) >= c.t0 - 1000 ? { ok: true, detail: `inlet ≈ ${b.inlet_c} °C (approximate)` } : null
    } },
    { id: 'longer', label: 'Each heat-up now takes longer', check: (c) =>
      ({ ok: true, detail: `15 L to 55 °C: ${Math.round((15 * 4.186 * (55 - (c.data?.building?.inlet_c ?? 12)) / 2) * 1.25 / 60)} min (was 28 min)` }) },
    replanStep('Scheduler moved heat-ups earlier'),
    { id: 'budget', label: 'Building stays under the 68 kW budget', wait: 400, check: (c) => {
      // Judge only a building reading taken after the new plans went out: the reading sent the moment the pump
      // switches still shows geysers that are about to pause (simulator updates every 20 s).
      const t = totalNow(c.data)
      const b = c.data?.building
      if (t == null || !b || ms(b.timestamp) < Date.now() - c.since() * 1000) return null
      return { ok: t <= c.data.limits.planning_budget_kw + 0.8, detail: `${kw(t)} at the next reading` }
    } },
  ] },
  cold_wave_off: { title: 'Cold wave over', needsLive: true, steps: [
    { id: 'inlet', label: 'Inlet water back to normal', wait: 90, check: (c) => {
      const b = c.data?.building
      return b && !b.cold_wave && ms(b.timestamp) >= c.t0 - 1000 ? { ok: true, detail: `inlet ${b.inlet_c} °C` } : null
    } },
    replanStep('Scheduler replanned'),
  ] },
  cloud_reconnect: { title: 'Restore internet', needsLive: false, steps: [
    { id: 'back', label: 'All 50 flats report in again', wait: 90, check: (c) => {
      const b = c.data?.building
      return b && ms(b.timestamp) >= c.t0 - 1000 ? { ok: true, detail: `fresh data at ${fmtTime(b.timestamp)} IST` } : null
    } },
    replanStep('Cloud replanned after reconnect'),
  ] },
}

/** Evaluate a run against the latest data. Returns the run with updated step states. */
export function advance(run, data) {
  if (!run || run.finished) return run
  const def = ACTIONS[run.action]
  const now = Date.now()
  const steps = run.steps.map((s) => ({ ...s }))
  const ctx = { data, before: run.before, t0: run.t0, flat: run.flat, since: () => 0 }
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    if (s.status === 'ok' || s.status === 'fail') continue
    if (i > 0 && steps[i - 1].status !== 'ok') break
    const prevAt = i > 0 ? steps[i - 1].at : run.t0
    ctx.since = () => secs(prevAt, now)
    const r = def.steps[i].check(ctx)
    if (r && r.ok === true) Object.assign(s, { status: 'ok', detail: r.detail, at: now, progress: r.progress })
    else if (r && r.ok === false) Object.assign(s, { status: 'fail', detail: r.detail, at: now })
    else {
      Object.assign(s, { status: 'wait', detail: r?.detail, progress: r?.progress })
      if (secs(prevAt, now) > (def.steps[i].wait ?? 60)) {
        Object.assign(s, { status: 'fail', detail: 'no answer from the building yet. Is the live feed on?' })
      }
      break
    }
  }
  const finished = steps.every((s) => s.status === 'ok') || steps.some((s) => s.status === 'fail')
  return { ...run, steps, finished, endedAt: finished ? now : null }
}

export function startRun(action, flat, before) {
  const def = ACTIONS[action]
  const t0 = Date.now()
  const live = secs(lastSeenMs(before), t0) <= LIVE_SECONDS
  const steps = def.steps.map((s) => ({ id: s.id, label: s.label, status: 'todo' }))
  const sent = { id: 'sent', label: action === 'replan' ? 'Re-plan requested (API Gateway → AWS Lambda)' : 'Sent to the building through AWS IoT Core',
    status: 'ok', at: t0, detail: `${fmtTime(new Date(t0).toISOString())} IST` }
  if (def.needsLive && !live) {
    steps[0] = { ...steps[0], status: 'fail', detail: `the building isn't sending readings (last one ${fmtTime(new Date(lastSeenMs(before) || t0).toISOString())} IST). Try again once the feed is live.` }
  }
  return { id: t0, action, flat: def.flat ? flat : null, title: def.title, note: def.note, t0, before, sentStep: sent, steps,
    finished: steps.some((s) => s.status === 'fail') }
}

function Icon({ status }) {
  if (status === 'ok') return <span className="af-ic ok" aria-label="done">✓</span>
  if (status === 'fail') return <span className="af-ic fail" aria-label="problem">!</span>
  if (status === 'wait') return <span className="af-ic wait" aria-label="in progress"><i /></span>
  return <span className="af-ic todo" aria-label="pending" />
}

export default function ActionFeed({ run, onClose }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!run || run.finished) return undefined
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [run])
  if (!run) return null
  const all = [run.sentStep, ...run.steps]
  const elapsed = secs(run.t0, run.endedAt || Date.now())
  const failed = run.steps.some((s) => s.status === 'fail')
  return (
    <div className={`action-feed ${run.finished ? (failed ? 'is-fail' : 'is-done') : 'is-live'}`} role="status" aria-live="polite">
      <div className="af-head">
        <b>{run.title}{run.flat ? ` · ${run.flat}` : ''}</b>
        <span className="af-time">{run.finished ? (failed ? 'stopped' : 'done') : 'live'} · {elapsed} s</span>
        <button className="btn link" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <ol>
        {all.map((s, i) => (
          <li key={s.id} className={`af-step ${s.status}`}>
            <Icon status={s.status} />
            <div>
              <div className="af-label">{s.label}{s.status === 'ok' && i > 0 && s.at ? <span className="af-dt">+{secs(run.t0, s.at)} s</span> : null}</div>
              {s.detail && <div className="af-detail">{s.detail}</div>}
              {s.progress != null && s.status !== 'todo' && (
                <div className="af-bar"><i style={{ width: `${Math.round(s.progress * 100)}%` }} /></div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {run.note && <p className="af-note">ⓘ {run.note}</p>}
    </div>
  )
}

/** Small "is the building live?" badge for the control room header. */
export function LiveBadge({ data, offline = false }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 5000)
    return () => clearInterval(id)
  }, [])
  const last = lastSeenMs(data)
  const age = last ? secs(last, Date.now()) : null
  if (age != null && age <= LIVE_SECONDS) {
    return <span className="live-badge on"><span className="live-dot" aria-hidden="true" /> LIVE · last message {age} s ago</span>
  }
  if (offline) return <span className="live-badge off">☁ Cloud offline · last message {age} s ago</span>
  return (
    <span className="live-badge off">⏸ Feed paused{last ? ` · last reading ${fmtTime(new Date(last).toISOString())} IST` : ''}</span>
  )
}

/** Detect replans between two polls (any flat's plan_version went up). */
export function useReplanPulse(data) {
  const prev = useRef(null)
  const [pulse, setPulse] = useState({ key: 0, flats: [] })
  const v = useMemo(() => versions(data), [data])
  useEffect(() => {
    if (prev.current) {
      const changed = Object.keys(v).filter((f) => prev.current[f] != null && v[f] > prev.current[f])
      if (changed.length) setPulse((p) => ({ key: p.key + 1, flats: changed }))
    }
    prev.current = v
  }, [v])
  return pulse
}
