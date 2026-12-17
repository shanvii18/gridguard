// Mock backend for UI development before AWS is deployed. Shapes match backend/api/api_handler.py exactly.
// Everything here is placeholder data, and the UI labels it "DEMO DATA" whenever this module is in use.
import { toUtcIso, nextIstOccurrence } from './time'

const FLATS = Array.from({ length: 50 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`)
const STATES = ['idle', 'idle', 'queued', 'heating', 'idle', 'paused', 'idle', 'heating', 'idle', 'queued']
const state = { pump: false, fault: null, requests: [], disconnected: false }

function seeded(i) {
  const x = Math.sin(i * 9301 + 49297) * 233280
  return x - Math.floor(x)
}

function trace() {
  const now = Date.now()
  const start = now - 2 * 3600000
  const out = []
  for (let t = start - (start % 300000), i = 0; t <= now; t += 300000, i++) {
    const base = 28 + 4 * Math.sin(i / 6) + seeded(i) * 2
    const pump = state.pump && t > now - 20 * 60000 ? 5 : i % 9 === 0 ? 5 : 0
    const geysers = Math.max(0, Math.min(68 - base - pump, 14 + 10 * Math.sin(i / 4 + 1))) // GridGuard keeps it ≤ 68
    out.push({ t: toUtcIso(new Date(t)), geysers_kw: +geysers.toFixed(2), base_kw: +base.toFixed(2),
      pump_kw: pump, other_kw: 0, total_kw: +(base + pump + geysers).toFixed(2) })
  }
  return out
}

function twin() {
  return FLATS.map((f, i) => {
    const st = state.fault === f ? 'heating' : STATES[i % STATES.length]
    return { flat_id: f, mode: i === 12 ? 'opt_out' : 'managed', plan_version: 3, tank_l: i % 3 ? 15 : 25,
      rated_kw: 2, state: st, kw: st === 'heating' ? 2 : 0, last_seen: toUtcIso(new Date()), alert: state.fault === f }
  })
}

const benchmark = {
  scenarios: 100,
  modes: {
    unmanaged: { runs: 100, peak_kw_avg: 88.4, peak_kw_worst: 96.1, over_limit_min_avg: 41.5, on_time_pct_avg: 100, kwh_avg: 52.3 },
    timer: { runs: 100, peak_kw_avg: 83.2, peak_kw_worst: 92.0, over_limit_min_avg: 27.0, on_time_pct_avg: 99.0, kwh_avg: 52.3 },
    gridguard: { runs: 100, peak_kw_avg: 66.1, peak_kw_worst: 67.9, over_limit_min_avg: 0, on_time_pct_avg: 97.2, kwh_avg: 52.3 },
  },
  peak_reduction_vs_unmanaged_pct: 25.2,
  peak_reduction_vs_timer_pct: 20.6,
}

const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 250))

export async function mockApi(method, path, body, session) {
  const [route, qs] = path.split('?')
  const tr = trace()
  const last = tr[tr.length - 1]
  const building = { timestamp: last.t, base_kw: last.base_kw, pump_kw: last.pump_kw, other_kw: 0, source: 'simulator',
    uncontrolled_kw: last.base_kw + last.pump_kw, headroom_kw: +(68 - last.base_kw - last.pump_kw).toFixed(2) }

  if (method === 'GET' && route === '/metrics') {
    const out = { generated_at: toUtcIso(new Date()), limits: { planning_budget_kw: 68, ceiling_kw: 72 }, building, benchmark }
    if (session?.role !== 'admin') return delay(out)
    const alerts = state.fault ? [{ flat_id: state.fault, type: 'suspected_stuck_thermostat', status: 'open',
      opened_at: toUtcIso(new Date(Date.now() - 6 * 60000)), last_seen: toUtcIso(new Date()), energy_kwh: 1.31,
      threshold_kwh: 1.22, kw: 2, message: 'Cycle energy 1.31 kWh exceeds 1.22 kWh (1.3× physics model) while drawing 2.00 kW of 2.0 kW rated: suspected stuck thermostat' }] : []
    Object.assign(out, { open_alerts: alerts, twin: twin(), load_trace: tr })
    if (qs?.includes('report=1')) {
      out.report = { source: 'template', fallback_reason: 'mock mode', bullets: [
        'Across 100 seeded mornings, GridGuard peak averaged 66.1 kW vs 88.4 kW unmanaged and 83.2 kW with individual timers (worst 67.9 kW vs 72 kW ceiling).',
        'Hot water ready on time: GridGuard 97.2%, unmanaged 100%, timers 99%. Minutes above limit per morning: 0 vs 41.5 unmanaged.',
        alerts.length ? `1 suspected stuck-thermostat alert(s) open: ${state.fault}. Inspect these geysers.` : 'No suspected stuck-thermostat faults are open.',
      ] }
    }
    return delay(out)
  }
  if (method === 'GET' && route === '/my-plan') {
    const flat = new URLSearchParams(qs || '').get('flat_id') || session.flatId
    const ready = state.requests.at(-1)?.ready_by || nextIstOccurrence('08:00')
    const end = new Date(new Date(ready).getTime() - 5 * 60000)
    const start = new Date(end.getTime() - 30 * 60000)
    return delay({
      flat_id: flat, device: { flat_id: flat, tank_l: 15, rated_kw: 2, mode: 'managed', plan_version: 3 },
      plan: { version: 3, valid_until: toUtcIso(end), ready_at: toUtcIso(end), infeasible: false, eta: null,
        segments: [{ start: toUtcIso(start), end: toUtcIso(end), status: 'scheduled' }] },
      requests: state.requests.length ? state.requests : [{ request_id: 'demo', flat_id: flat, ready_by: ready, target_c: 55,
        repeat_days: ['mon', 'tue', 'wed', 'thu', 'fri'], priority: 'normal' }],
      status: { flat_id: flat, timestamp: toUtcIso(new Date()), kw: 0, state: 'queued', energy_kwh: 0, source: 'simulator' },
      alert: state.fault === flat ? { flat_id: flat, status: 'open' } : null,
      heating_estimate: { tank_l: 15, rated_kw: 2, inlet_c: 12, target_c: 55, loss_factor: 1.25, minutes: 28.1, kwh: 0.94 },
    })
  }
  if (method === 'POST' && route === '/requests') {
    const req = { request_id: crypto.randomUUID(), flat_id: session.flatId, priority: 'normal', ...body }
    state.requests = [...state.requests, req].slice(-5)
    return delay({ request: req, status: 'scheduling' })
  }
  if (method === 'POST' && route === '/demo') {
    if (body.action === 'pump_on') state.pump = true
    if (body.action === 'pump_off') state.pump = false
    if (body.action === 'inject_fault') state.fault = body.flat_id
    if (body.action === 'clear_fault') state.fault = null
    if (body.action === 'cloud_disconnect') state.disconnected = true
    if (body.action === 'cloud_reconnect') state.disconnected = false
    return delay({ accepted: body.action })
  }
  throw new Error(`mock: no route ${method} ${path}`)
}
