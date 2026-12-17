import { useState } from 'react'
import { api } from '../api'
import { usePoll } from '../usePoll'
import { fmtDateTime, fmtTime } from '../time'
import Comparison from './Comparison'
import LoadChart from './LoadChart'
import TwinGrid from './TwinGrid'

const FLATS = Array.from({ length: 50 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`)

function Stat({ label, value, unit, sub }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value">{value}{unit && <span className="unit">{unit}</span>}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  )
}

function Alerts({ alerts }) {
  return (
    <div className="card">
      <div className="card-head">
        <h2>Fault alerts</h2>
        {alerts.length ? <span className="pill critical">⚠ {alerts.length} open</span> : <span className="pill good">✓ none open</span>}
      </div>
      {alerts.length === 0 ? (
        <p className="muted small">The physics-based check flags a geyser that keeps drawing full power well past the energy its tank needs.</p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {alerts.map((a) => (
            <div key={a.flat_id} className="alert-box">
              <strong>⚠ Flat {a.flat_id}: suspected stuck thermostat</strong>
              <div className="small" style={{ marginTop: 4 }}>
                {a.energy_kwh} kWh used vs {a.threshold_kwh} kWh threshold, still drawing {a.kw} kW.
                Since {fmtTime(a.opened_at)} IST · last seen {fmtTime(a.last_seen)} IST
              </div>
            </div>
          ))}
          <p className="footnote">Rule-based advisory alert, not certified protection. GridGuard never switches geysers off on its own.</p>
        </div>
      )}
    </div>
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
    <div className="card report">
      <div className="card-head">
        <h2>Admin summary</h2>
        <button className="btn primary" onClick={generate} disabled={busy}>{busy ? 'Generating…' : rep ? 'Regenerate' : 'Generate summary'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!rep ? (
        <p className="muted small">Three plain-language bullets written from the computed metrics only. Every number is checked before it is shown.</p>
      ) : (
        <>
          <span className={`pill ${rep.source === 'bedrock' ? 'good' : 'neutral'}`}>
            {rep.source === 'bedrock' ? `✓ Amazon Bedrock · ${rep.model_id} · numbers verified` : `Template (${rep.fallback_reason})`}
          </span>
          <ul>{rep.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
        </>
      )}
    </div>
  )
}

function DemoControls({ onDone }) {
  const [flat, setFlat] = useState('F07')
  const [busy, setBusy] = useState('')
  const [log, setLog] = useState([])

  async function run(action, needsFlat) {
    setBusy(action)
    try {
      await api.demo(action, needsFlat ? flat : undefined)
      setLog((l) => [`${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })}  ${action}${needsFlat ? ` ${flat}` : ''} ✓`, ...l].slice(0, 5))
      setTimeout(onDone, 1500)
    } catch (e) {
      setLog((l) => [`${action} failed: ${e.message}`, ...l].slice(0, 5))
    } finally {
      setBusy('')
    }
  }
  const b = (action, label, needsFlat = false, cls = '') => (
    <button className={`btn ${cls}`} disabled={!!busy} onClick={() => run(action, needsFlat)}>{busy === action ? '…' : label}</button>
  )

  return (
    <div className="card">
      <h2>Demo controls</h2>
      <p className="muted small">Drive the simulated building for the walkthrough. Every action goes through AWS IoT Core.</p>
      <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
        <div className="row">{b('pump_on', 'Water pump ON')}{b('pump_off', 'Pump OFF')}{b('replan', 'Replan now')}</div>
        <div className="row">
          <select value={flat} onChange={(e) => setFlat(e.target.value)} aria-label="Flat">{FLATS.map((f) => <option key={f}>{f}</option>)}</select>
          {b('inject_fault', 'Inject thermostat fault', true, 'danger')}{b('clear_fault', 'Clear fault', true)}
        </div>
        <div className="row">{b('cloud_disconnect', 'Disconnect cloud')}{b('cloud_reconnect', 'Reconnect')}</div>
      </div>
      {log.length > 0 && <pre className="small muted" style={{ margin: '10px 0 0', whiteSpace: 'pre-wrap' }}>{log.join('\n')}</pre>}
    </div>
  )
}

export default function AdminView() {
  const { data, error, loading, refresh } = usePoll(() => api.metrics(false), 10000)
  if (loading && !data) return <main><p className="muted">Loading building…</p></main>
  if (!data) return <main><p className="error">{error}</p></main>

  const { limits, building, twin = [], open_alerts: alerts = [], load_trace: trace = [] } = data
  const latest = trace.filter((r) => r.total_kw !== null).at(-1)
  const heating = twin.filter((t) => t.state === 'heating').length
  return (
    <main>
      {error && <p className="error" role="alert">{error} (showing last data)</p>}
      <div className="grid-4">
        <Stat label="Building load now" value={latest ? latest.total_kw : '-'} unit="kW" sub={`of ${limits.planning_budget_kw} kW budget`} />
        <Stat label="Headroom for geysers" value={building ? building.headroom_kw : '-'} unit="kW"
          sub={building ? `base ${building.base_kw} + pump ${building.pump_kw} kW` : 'no building data yet'} />
        <Stat label="Geysers heating" value={heating} unit={`/ ${twin.length}`} sub="scheduled within budget" />
        <Stat label="Open fault alerts" value={alerts.length} sub={alerts.length ? alerts.map((a) => a.flat_id).join(', ') : 'all clear'} />
      </div>
      <LoadChart trace={trace} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} />
      <div className="grid-2">
        <TwinGrid twin={twin} />
        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <Alerts alerts={alerts} />
          <DemoControls onDone={refresh} />
        </div>
      </div>
      <div className="grid-2">
        <Comparison benchmark={data.benchmark} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} />
        <Report />
      </div>
      <p className="footnote">Updated {fmtDateTime(data.generated_at)}. Simulated building of 50 flats with virtual geysers; building figures are planning assumptions, not measured site data.</p>
    </main>
  )
}
