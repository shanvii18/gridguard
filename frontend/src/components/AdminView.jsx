import { useState } from 'react'
import { api } from '../api'
import { usePoll } from '../usePoll'
import { fmtDateTime, fmtTime } from '../time'
import Comparison from './Comparison'
import LoadChart from './LoadChart'
import ResidentsPanel from './ResidentsPanel'
import Tower, { TowerLegend } from './Tower'
import { Bolt, Flame } from './icons'

const FLATS = Array.from({ length: 50 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`)

function Meter({ parts, budget, ceiling, max = 80 }) {
  const pct = (v) => `${(Math.min(v, max) / max) * 100}%`
  return (
    <div>
      <div className="meter" role="img" aria-label={parts.map((p) => `${p.label} ${p.kw} kW`).join(', ')}>
        <div className="fill" style={{ width: pct(parts.reduce((a, p) => a + p.kw, 0)) }}>
          {parts.map((p) => <span key={p.label} style={{ width: `${(p.kw / Math.max(0.01, parts.reduce((a, x) => a + x.kw, 0))) * 100}%`, background: p.color }} />)}
        </div>
        <span className="mark budget" style={{ left: pct(budget) }} />
        <span className="mark ceiling" style={{ left: pct(ceiling) }} />
      </div>
      <div className="meter-labels"><span>0</span><span style={{ marginLeft: 'auto', marginRight: 12 }}>budget {budget} · ceiling {ceiling} kW</span><span>{max}</span></div>
      <div className="legend" style={{ marginTop: 6 }}>
        {parts.map((p) => <span key={p.label}><span className="swatch" style={{ background: p.color }} />{p.label} <b className="num">{p.kw}</b></span>)}
      </div>
    </div>
  )
}

function Alerts({ alerts }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div><div className="eyebrow">Fault detection</div><h2 style={{ marginTop: 6 }}>Geyser health</h2></div>
        {alerts.length ? <span className="pill critical">⚠ {alerts.length} open</span> : <span className="pill good">✓ all healthy</span>}
      </div>
      {alerts.length === 0 ? (
        <p className="muted small">A physics check flags a geyser that keeps drawing full power long after its tank should be hot (1.3 × the modelled energy).</p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {alerts.map((a) => (
            <div key={a.flat_id} className="alert-box" role="alert">
              <strong>⚠ Flat {a.flat_id}: suspected stuck thermostat</strong>
              <div className="small mono" style={{ marginTop: 6, color: 'var(--text-2)' }}>
                {a.energy_kwh} kWh used · threshold {a.threshold_kwh} kWh · still {a.kw} kW
              </div>
              <div className="tiny dim" style={{ marginTop: 2 }}>open since {fmtTime(a.opened_at)} IST · last seen {fmtTime(a.last_seen)} IST</div>
            </div>
          ))}
          <p className="footnote">Rule-based advisory alert, not certified protection. GridGuard never switches a geyser off on its own.</p>
        </div>
      )}
    </section>
  )
}

function Report() {
  const [rep, setRep] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function generate() {
    setBusy(true)
    setError('')
    try {
      setRep((await api.metrics(true)).report)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel report">
      <div className="panel-head">
        <div><div className="eyebrow">Amazon Bedrock</div><h2 style={{ marginTop: 6 }}>Admin summary</h2></div>
        <button className="btn primary" onClick={generate} disabled={busy}>{busy ? 'Writing…' : rep ? 'Regenerate' : 'Generate summary'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!rep ? (
        <p className="muted small">Three plain-language bullets written only from the computed metrics. Every number is checked against the data before it is shown; if a check fails, a fixed template is used instead.</p>
      ) : (
        <>
          <span className={`pill ${rep.source === 'bedrock' ? 'good' : ''}`}>
            {rep.source === 'bedrock' ? `✓ Bedrock · ${rep.model_id} · numbers verified` : `Template · ${rep.fallback_reason}`}
          </span>
          <ul>{rep.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
        </>
      )}
    </section>
  )
}

function DemoControls({ onDone, flat, setFlat }) {
  const [busy, setBusy] = useState('')
  const [log, setLog] = useState([])
  async function run(action, needsFlat) {
    setBusy(action)
    try {
      await api.demo(action, needsFlat ? flat : undefined)
      setLog((l) => [`${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })}  ${action}${needsFlat ? ` ${flat}` : ''}  ✓ sent via AWS IoT Core`, ...l].slice(0, 4))
      setTimeout(onDone, 1200)
    } catch (e) {
      setLog((l) => [`${action} failed: ${e.message}`, ...l].slice(0, 4))
    } finally {
      setBusy('')
    }
  }
  const b = (action, label, needsFlat = false, cls = '') => (
    <button className={`btn ${cls}`} disabled={!!busy} onClick={() => run(action, needsFlat)}>{busy === action ? '…' : label}</button>
  )
  return (
    <section className="kpi" style={{ padding: 16 }}>
      <div className="eyebrow" style={{ marginBottom: 12 }}>Demo controls · sent through AWS IoT Core</div>
      <div style={{ display: 'grid', gap: 12 }}>
        <div><div className="eyebrow" style={{ marginBottom: 8 }}>Building load</div>
          <div className="row">{b('pump_on', <><Bolt style={{ width: 16 }} /> Water pump ON</>, false, 'cold')}{b('pump_off', 'Pump OFF')}{b('replan', 'Replan now')}</div></div>
        <div><div className="eyebrow" style={{ marginBottom: 8 }}>Fault</div>
          <div className="row">
            <select value={flat} onChange={(e) => setFlat(e.target.value)} aria-label="Flat" style={{ width: 96 }}>{FLATS.map((f) => <option key={f}>{f}</option>)}</select>
            {b('inject_fault', 'Inject stuck thermostat', true, 'danger')}{b('clear_fault', 'Clear', true)}
          </div></div>
        <div><div className="eyebrow" style={{ marginBottom: 8 }}>Connectivity</div>
          <div className="row">{b('cloud_disconnect', 'Disconnect cloud')}{b('cloud_reconnect', 'Reconnect')}</div></div>
      </div>
      {log.length > 0 && <div className="log" role="status">{log.join('\n')}</div>}
    </section>
  )
}

function TwinTable({ twin }) {
  return (
    <div style={{ maxHeight: 420, overflow: 'auto' }}>
      <table className="data">
        <thead><tr><th>Flat</th><th>State</th><th>kW</th><th>Tank</th><th>Mode</th><th>Plan</th></tr></thead>
        <tbody>{twin.map((t) => (
          <tr key={t.flat_id}><td>{t.flat_id}{t.alert ? ' ⚠' : ''}</td><td>{t.state}</td><td>{t.kw}</td><td>{t.tank_l} L</td><td>{t.mode === 'opt_out' ? 'opted out' : 'managed'}</td><td>v{t.plan_version}</td></tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export default function AdminView() {
  const { data, error, loading, refresh } = usePoll(() => api.metrics(false), 8000)
  const [flat, setFlat] = useState('F07')
  const [table, setTable] = useState(false)
  if (loading && !data) return <main><p className="muted">Connecting to the building…</p></main>
  if (!data) return <main><p className="error">{error}</p></main>

  const { limits, building, twin = [], open_alerts: alerts = [], load_trace: trace = [] } = data
  const latest = trace.filter((r) => r.total_kw !== null).at(-1)
  const total = latest ? latest.total_kw : null
  const heating = twin.filter((t) => t.state === 'heating').length
  const queued = twin.filter((t) => t.state === 'queued').length
  const paused = twin.filter((t) => t.state === 'paused').length
  const optedOut = twin.filter((t) => t.mode === 'opt_out').length
  const over = total != null && total > limits.planning_budget_kw

  return (
    <main>
      {error && <p className="error" role="alert">{error} (showing last data)</p>}
      <section className="hero">
        <div>
          <div className="panel-head" style={{ marginBottom: 4 }}>
            <div className="eyebrow">Digital twin · 50 flats</div>
            <button className="btn link" onClick={() => setTable((t) => !t)}>{table ? 'Show building' : 'Show as table'}</button>
          </div>
          {table ? <TwinTable twin={twin} /> : (
            <>
              <Tower twin={twin} totalKw={total} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} selected={flat} onSelect={setFlat} />
              <TowerLegend />
            </>
          )}
        </div>
        <div className="hero-side">
          <div>
            <div className="eyebrow">Building load now</div>
            <div className="bignum" style={{ marginTop: 10 }}>
              <span className="v num" style={{ color: over ? '#ff8a95' : undefined }}>{total ?? '–'}</span>
              <span className="u">kW</span>
              <span className="of">/ {limits.planning_budget_kw} budget</span>
            </div>
            <p className="hero-title" style={{ marginTop: 14 }}>
              {total == null ? 'Waiting for building telemetry.' : over
                ? <>Above budget. <em>Pausing eligible heating.</em></>
                : <><em>{(limits.planning_budget_kw - total).toFixed(1)} kW</em> spare under the budget.</>}
            </p>
            {building && <p className="muted small" style={{ margin: '8px 0 0' }}>
              Geysers may use up to <b className="mono">{building.headroom_kw} kW</b> right now: {limits.planning_budget_kw} kW budget − {building.base_kw} kW base − {building.pump_kw} kW pump.
            </p>}
          </div>
          {latest && (
            <Meter budget={limits.planning_budget_kw} ceiling={limits.ceiling_kw} parts={[
              { label: 'Base', kw: latest.base_kw ?? 0, color: 'var(--series-1)' },
              { label: 'Pump', kw: latest.pump_kw ?? 0, color: 'var(--series-2)' },
              { label: 'Geysers', kw: latest.geysers_kw ?? 0, color: 'var(--series-3)' },
            ]} />
          )}
          <div className="kpis">
            <div className="kpi"><div className="eyebrow"><Flame style={{ width: 12, verticalAlign: -1 }} /> Heating</div><div className="v">{heating}<small>/ {twin.length}</small></div><div className="s">{queued} scheduled · {paused} paused</div></div>
            <div className="kpi"><div className="eyebrow">Pump</div><div className="v">{building?.pump_kw ?? 0}<small>kW</small></div><div className="s">{building?.pump_kw ? 'running, capacity adjusted' : 'off'}</div></div>
            <div className={`kpi ${alerts.length ? 'alerting' : ''}`}><div className="eyebrow">Fault alerts</div><div className="v">{alerts.length}</div><div className="s">{alerts.length ? alerts.map((a) => a.flat_id).join(', ') : 'all clear'}</div></div>
            <div className="kpi"><div className="eyebrow">Opted out</div><div className="v">{optedOut}</div><div className="s">on their own timers</div></div>
          </div>
          <DemoControls onDone={refresh} flat={flat} setFlat={setFlat} />
          <p className="footnote" style={{ margin: 0 }}>Updated {fmtDateTime(data.generated_at)} · click a window to pick a flat for the fault demo</p>
        </div>
      </section>

      <LoadChart trace={trace} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} />

      <div className="grid-2">
        <div className="stack">
          <Alerts alerts={alerts} />
        </div>
        <div className="stack">
          <Report />
          <ResidentsPanel />
        </div>
      </div>

      <Comparison benchmark={data.benchmark} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} tariff={limits.tariff_inr_per_kwh} />
      <p className="footnote">Simulated building of 50 flats with virtual geysers. Building figures are planning assumptions, not measured site data.</p>
    </main>
  )
}
