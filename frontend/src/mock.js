// Mock backend for UI development before AWS is deployed. Shapes match backend/api/api_handler.py exactly.
// Everything here is placeholder data, and the UI labels it "DEMO DATA" whenever this module is in use.
import { nextIstOccurrence, toUtcIso } from './time'

const FLATS = Array.from({ length: 50 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`)
const OPT_OUT = new Set(['F13', 'F37'])
const state = {
  pump: false, coldWave: false, away: {}, fault: null, faultAt: 0, requests: [], disconnected: false, discAt: 0, mode: {}, bumps: {},
  residents: [
    { username: 'u-ravi', name: 'Ravi Kumar', email: 'ravi@gridguard.demo', email_verified: true, requested_flat: 'F12', flat_id: '', status: 'CONFIRMED', enabled: true, created_at: '2026-12-17T09:12:00Z', role: 'pending' },
    { username: 'u-meera', name: 'Meera Iyer', email: 'meera@gridguard.demo', email_verified: true, requested_flat: 'F31', flat_id: '', status: 'CONFIRMED', enabled: true, created_at: '2026-12-17T10:40:00Z', role: 'pending' },
    { username: 'u-asha', name: 'Asha', email: 'asha@gridguard.demo', email_verified: true, requested_flat: 'F07', flat_id: 'F07', status: 'CONFIRMED', enabled: true, created_at: '2026-12-16T08:00:00Z', role: 'resident' },
  ],
}

function seeded(i) {
  const x = Math.sin(i * 9301 + 49297) * 233280
  return x - Math.floor(x)
}

const minuteSlot = () => Math.floor(Date.now() / 60000)

function trace() {
  const now = Date.now()
  const start = now - 2 * 3600000
  const out = []
  for (let t = start - (start % 300000), i = 0; t <= now; t += 300000, i++) {
    const base = 27 + 4 * Math.sin(i / 6) + seeded(i) * 1.5
    const lastBucket = t + 300000 > now
    const pump = lastBucket ? (state.pump ? 5 : 0) : state.pump && t > now - 20 * 60000 ? 5 : i % 11 === 3 ? 5 : 0
    const geysers = Math.max(0, Math.min(67 - base - pump, 22 + 12 * Math.sin(i / 4 + 1))) // GridGuard keeps it ≤ 68
    const g = Math.round(geysers / 2) * 2
    out.push({ t: toUtcIso(new Date(t)), geysers_kw: g, base_kw: +base.toFixed(2), pump_kw: pump, other_kw: 0, total_kw: +(base + pump + g).toFixed(2) })
  }
  return out
}

function twin(geysersKw) {
  const heatingN = Math.round(geysersKw / 2)
  const k = minuteSlot()
  const order = FLATS.map((f, i) => [f, seeded(i * 7 + Math.floor(k / 2))]).sort((a, b) => a[1] - b[1]).map(([f]) => f)
  const heating = new Set(order.filter((f) => !OPT_OUT.has(f)).slice(0, heatingN))
  return FLATS.map((f, i) => {
    const managed = (state.mode[f] || (OPT_OUT.has(f) ? 'opt_out' : 'managed')) === 'managed'
    let st = heating.has(f) ? 'heating' : seeded(i + k) > 0.62 ? 'queued' : 'idle'
    if (!managed) st = seeded(i + k) > 0.7 ? 'override' : 'idle'
    if (state.pump && st === 'heating' && seeded(i) > 0.8) st = 'paused'
    if (state.fault === f) st = 'heating'
    const tank = (i + 1) % 3 ? 15 : 25
    const threshold = tank === 15 ? 1.22 : 2.03
    return { flat_id: f, mode: managed ? 'managed' : 'opt_out', plan_version: 3 + (i % 4) + (state.bumps[f] || 0), tank_l: tank,
      rated_kw: 2, state: st, kw: st === 'heating' || st === 'override' ? 2 : 0, last_seen: seenAt(),
      energy_kwh: state.fault === f ? faultEnergy() : st === 'heating' ? +(seeded(i + k) * 0.8).toFixed(2) : 0,
      threshold_kwh: threshold, alert: state.fault === f && faultEnergy() > threshold,
      plan: mockPlan(st, i, k), away: !!state.away[f] && new Date(state.away[f]) > new Date() }
  })
}

// Demo-mode P1 forecast (heuristic): with the pump on the next 15 min run close to the budget.
function mockForecast(last) {
  const at = (m) => toUtcIso(new Date(Date.now() + m * 60000))
  const k15 = +(last.total_kw + (state.pump ? 4.2 : 1.1) + (state.coldWave ? 1.8 : 0)).toFixed(1)
  const k30 = +(k15 - 2.4).toFixed(1)
  const pts = [{ in_min: 15, at: at(15), kw: k15, over: k15 > 68 }, { in_min: 30, at: at(30), kw: k30, over: k30 > 68 }]
  const first = pts.find((p) => p.over)
  return { available: true, label: 'heuristic', budget_kw: 68, points: pts, risk: !!first, risk_in_min: first ? first.in_min : null,
    peak_kw: Math.max(k15, k30) }
}

// Demo-mode plan summary so every twin colour shows: idle flats that already heated are "ready",
// a few are delayed with an ETA (building full), queued ones start in the next slot.
function mockPlan(st, i, k) {
  const r = seeded(i * 3 + k)
  const at = (min) => toUtcIso(new Date(Date.now() + min * 60000))
  if (st === 'queued') return { next: at(5 + Math.round(r * 20)), ready: false, eta: r > 0.85 ? at(70) : null }
  if (st === 'idle') return { next: null, ready: r > 0.35, eta: null }
  return { next: null, ready: false, eta: null }
}

// Mock-only time compression so the demo feed can be tried without AWS: a stuck thermostat passes its
// threshold in about 40 s instead of the real 8–14 min.
const faultEnergy = () => +(0.25 + Math.max(0, Date.now() - state.faultAt) / 1000 * 0.025).toFixed(2)
const seenAt = () => toUtcIso(new Date(state.disconnected ? state.discAt : Date.now()))
function bumpPlans(n) {
  setTimeout(() => {
    FLATS.filter((f) => !OPT_OUT.has(f)).sort(() => Math.random() - 0.5).slice(0, n)
      .forEach((f) => { state.bumps[f] = (state.bumps[f] || 0) + 1 })
  }, 2500)
}

const benchmark = {
  scenarios: 100,
  modes: {
    unmanaged: { runs: 100, peak_kw_avg: 80.3, peak_kw_worst: 96.3, over_limit_min_avg: 34.5, on_time_pct_avg: 76.7, kwh_avg: 58.7 },
    timer: { runs: 100, peak_kw_avg: 82.2, peak_kw_worst: 100.4, over_limit_min_avg: 31.4, on_time_pct_avg: 99.1, kwh_avg: 58.7 },
    gridguard: { runs: 100, peak_kw_avg: 67.4, peak_kw_worst: 70.6, over_limit_min_avg: 0.2, on_time_pct_avg: 99.1, kwh_avg: 58.5 },
  },
  peak_reduction_vs_unmanaged_pct: 16.1,
  peak_reduction_vs_timer_pct: 18.0,
}

const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 220))
const err = (status, message) => Object.assign(new Error(message), { status })

function plan(flat, now) {
  const req = state.requests.filter((r) => r.flat_id === flat).at(-1)
  const ready = req?.ready_by || nextIstOccurrence('07:30')
  const readyMs = new Date(ready).getTime()
  const need = 30 * 60000
  // Heat-now requests within the next hour: show the capacity-aware outcome.
  if (req?.heat_now) {
    const busy = state.pump
    const start = busy ? now + 25 * 60000 : now
    return { version: 7, valid_until: toUtcIso(new Date(start + need)), ready_at: toUtcIso(new Date(start + need)),
      infeasible: busy, eta: busy ? toUtcIso(new Date(start + need)) : null,
      segments: [{ start: toUtcIso(new Date(start)), end: toUtcIso(new Date(start + need)), status: busy ? 'infeasible' : 'scheduled' }] }
  }
  const start = Math.max(readyMs - 85 * 60000, now - 12 * 60000)
  return { version: 6, valid_until: toUtcIso(new Date(start + need)), ready_at: toUtcIso(new Date(start + need)), infeasible: false, eta: null,
    segments: [{ start: toUtcIso(new Date(start)), end: toUtcIso(new Date(start + need)), status: 'scheduled' }] }
}

export async function mockApi(method, path, body, session) {
  const [route, qs] = path.split('?')
  const tr = trace()
  const last = tr[tr.length - 1]
  const building = { timestamp: seenAt(), base_kw: last.base_kw, pump_kw: last.pump_kw, other_kw: 0, source: 'simulator',
    uncontrolled_kw: +(last.base_kw + last.pump_kw).toFixed(2), headroom_kw: +(68 - last.base_kw - last.pump_kw).toFixed(2),
    inlet_c: state.coldWave ? 6 : 12, cold_wave: state.coldWave }
  const now = Date.now()

  if (method === 'GET' && route === '/metrics') {
    const out = { generated_at: toUtcIso(new Date()), limits: { planning_budget_kw: 68, ceiling_kw: 72, tariff_inr_per_kwh: 8 }, building, benchmark }
    if (session?.role !== 'admin') return delay(out)
    const tw = twin(last.geysers_kw)
    const alerts = tw.filter((t) => t.alert).map((t) => ({ flat_id: t.flat_id, type: 'suspected_stuck_thermostat', status: 'open',
      opened_at: toUtcIso(new Date(state.faultAt + 38000)), last_seen: seenAt(), energy_kwh: t.energy_kwh,
      threshold_kwh: t.threshold_kwh, kw: 2, message: `Cycle energy ${t.energy_kwh} kWh exceeds ${t.threshold_kwh} kWh (1.3× physics model) while drawing 2.00 kW of 2.0 kW rated: suspected stuck thermostat` }))
    Object.assign(out, { open_alerts: alerts, twin: tw, load_trace: tr, forecast: mockForecast(last) })
    if (qs?.includes('report=1')) {
      out.report = { source: 'template', fallback_reason: 'mock mode', bullets: [
        'Across 100 seeded mornings, GridGuard peak averaged 67.4 kW vs 80.3 kW unmanaged and 82.2 kW with individual timers (worst 70.6 kW vs 72 kW ceiling).',
        'Hot water ready on time: GridGuard 99.1%, unmanaged 76.7%, timers 99.1%. Minutes above limit per morning: 0.2 vs 34.5 unmanaged.',
        alerts.length ? `1 suspected stuck-thermostat alert(s) open: ${state.fault}. Inspect these geysers.` : 'No suspected stuck-thermostat faults are open.',
      ] }
    }
    return delay(out)
  }
  if (method === 'GET' && route === '/my-plan') {
    const flat = new URLSearchParams(qs || '').get('flat_id') || session.flatId
    const mode = state.mode[flat] || (OPT_OUT.has(flat) ? 'opt_out' : 'managed')
    const isAway = state.away[flat] && new Date(state.away[flat]) > new Date()
    const p = mode === 'managed' && !isAway ? plan(flat, now) : null
    const seg = p?.segments[0]
    const heatingNow = seg && new Date(seg.start).getTime() <= now && now < new Date(seg.end).getTime() && seg.status !== 'infeasible'
    const doneFrac = seg ? Math.max(0, Math.min(1, (now - new Date(seg.start).getTime()) / (new Date(seg.end) - new Date(seg.start)))) : 0
    const reqs = state.requests.filter((r) => r.flat_id === flat && !r.heat_now)
    return delay({
      flat_id: flat, device: { flat_id: flat, tank_l: 15, rated_kw: 2, mode, plan_version: 6, ...(state.away[flat] ? { away_until: state.away[flat] } : {}) },
      plan: p,
      requests: reqs.length ? reqs : [{ request_id: 'demo', flat_id: flat, ready_by: nextIstOccurrence('07:30'), target_c: 55,
        repeat_days: ['mon', 'tue', 'wed', 'thu', 'fri'], priority: 'normal' }],
      status: { flat_id: flat, timestamp: toUtcIso(new Date()), kw: heatingNow ? 2 : 0, state: heatingNow ? 'heating' : 'queued',
        energy_kwh: +(0.94 * doneFrac).toFixed(3), source: 'simulator' },
      alert: state.fault === flat ? { flat_id: flat, status: 'open' } : null,
      heating_estimate: state.coldWave
        ? { tank_l: 15, rated_kw: 2, inlet_c: 6, target_c: 55, loss_factor: 1.25, minutes: 32.0, kwh: 1.07, cold_wave: true }
        : { tank_l: 15, rated_kw: 2, inlet_c: 12, target_c: 55, loss_factor: 1.25, minutes: 28.1, kwh: 0.94, cold_wave: false },
    })
  }
  if (method === 'POST' && route === '/requests') {
    const flat = body.flat_id || session.flatId
    if ((state.mode[flat] || (OPT_OUT.has(flat) ? 'opt_out' : 'managed')) === 'opt_out') throw err(409, 'this flat has opted out of GridGuard scheduling')
    const heatNow = new Date(body.ready_by).getTime() - now < 50 * 60000 && !body.repeat_days?.length
    const req = { request_id: crypto.randomUUID(), flat_id: flat, priority: 'normal', ...body, heat_now: heatNow }
    state.requests = [...state.requests, req].slice(-6)
    return delay({ request: req, status: 'scheduling' })
  }
  if (method === 'POST' && route === '/requests/remove') {
    state.requests = state.requests.filter((r) => r.request_id !== body.request_id)
    return delay({ removed: body.request_id, status: 'scheduling' })
  }
  if (method === 'POST' && route === '/my-device') {
    const flat = body.flat_id || session.flatId
    if ('away_until' in body && !('mode' in body)) {
      state.away[flat] = body.away_until
      return delay({ flat_id: flat, away_until: body.away_until, mode: 'managed' })
    }
    const prev = state.mode[flat] || (OPT_OUT.has(flat) ? 'opt_out' : 'managed')
    state.mode[flat] = body.mode
    return delay({ flat_id: flat, mode: body.mode, changed: prev !== body.mode, plan_version: 7 })
  }
  if (method === 'POST' && route === '/demo') {
    const a = body.action
    if (state.disconnected && a !== 'cloud_reconnect' && a !== 'replan') return delay({ accepted: a })   // the building can't hear it
    if (a === 'pump_on') { state.pump = true; bumpPlans(6) }
    if (a === 'pump_off') { state.pump = false; bumpPlans(4) }
    if (a === 'cold_wave_on') { state.coldWave = true; bumpPlans(8) }
    if (a === 'cold_wave_off') { state.coldWave = false; bumpPlans(4) }
    if (a === 'replan') bumpPlans(3)
    if (a === 'inject_fault') { state.fault = body.flat_id; state.faultAt = Date.now() }
    if (a === 'clear_fault') state.fault = null
    if (a === 'cloud_disconnect') { state.disconnected = true; state.discAt = Date.now() }
    if (a === 'cloud_reconnect') { state.disconnected = false; bumpPlans(5) }
    return delay({ accepted: body.action })
  }
  if (method === 'GET' && route === '/residents') {
    return delay({ pending: state.residents.filter((r) => r.role === 'pending'), residents: state.residents.filter((r) => r.role === 'resident') })
  }
  if (method === 'POST' && route === '/residents') {
    const r = state.residents.find((x) => x.username === body.username)
    if (!r) throw err(404, 'no such user')
    if (body.action === 'approve') Object.assign(r, { role: 'resident', flat_id: body.flat_id })
    if (body.action === 'reject') state.residents = state.residents.filter((x) => x !== r)
    return delay({ ok: true })
  }
  throw new Error(`mock: no route ${method} ${path}`)
}
