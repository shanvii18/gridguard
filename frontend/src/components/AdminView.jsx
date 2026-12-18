import { useEffect, useState } from 'react'
import { api } from '../api'
import { usePoll } from '../usePoll'
import { fmtDateTime, fmtTime } from '../time'
import ActionFeed, { ACTIONS, LiveBadge, advance, lastSeenMs, LIVE_SECONDS, startRun, useReplanPulse } from './ActionFeed'
import Comparison from './Comparison'
import LoadChart from './LoadChart'
import ResidentsPanel from './ResidentsPanel'
import Tower, { TowerLegend, LABEL, cls as twinClass, twinCounts } from './Tower'
import { Bolt, Flame } from './icons'
import { Skeleton, StateBox } from './States'
import PowerRing from './PowerRing'

const PAUSE_SECONDS = 300   // no reading for 5 min → "Live feed paused" banner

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
        <div><div className="eyebrow">Report for the building manager</div><h2 style={{ marginTop: 6 }}>Admin summary</h2></div>
        <button className="btn primary" onClick={generate} disabled={busy}>{busy ? 'Writing…' : rep ? 'Regenerate' : 'Generate summary'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!rep ? (
        <p className="muted small">Three plain-language bullets written only from the computed metrics. Every number is checked against the data before it is shown; if a check fails, a fixed template is used instead.</p>
      ) : (
        <>
          <span className={`pill ${rep.source === 'bedrock' ? 'good' : ''}`} title={rep.source === 'bedrock' ? rep.model_id : rep.fallback_reason}>
            {rep.source === 'bedrock' ? '✓ Written by Amazon Bedrock · every number checked' : 'Written from a fixed template · AI summary is off'}
          </span>
          <ul>{rep.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
        </>
      )}
    </section>
  )
}

/** P1 predictive overload: a heuristic look 15 and 30 min ahead (load trend + heating already planned). */
function Forecast({ f, stale }) {
  if (!f?.available || stale) return null
  const p = f.points || []
  return (
    <div className={`forecast ${f.risk ? 'risk' : ''}`}>
      <span className="fc-title">{f.risk ? `Overload risk in ~${f.risk_in_min} min` : 'No overload expected'}</span>
      <span className="fc-pts">{p.map((x) => <span key={x.in_min} className={x.over ? 'over' : ''}>+{x.in_min} min <b className="mono">{x.kw} kW</b></span>)}</span>
      <span className="fc-tag">heuristic</span>
      {f.risk && <span className="fc-note">GridGuard will hold back unstarted heating to stay under {f.budget_kw} kW.</span>}
    </div>
  )
}

const HINT = {
  pump_on: 'adds 5 kW the geysers cannot use; watch GridGuard make room',
  pump_off: 'gives the 5 kW back to the geysers',
  replan: 're-plans all 50 flats right now',
  inject_fault: 'the chosen geyser ignores its thermostat and keeps heating',
  clear_fault: 'the thermostat works again; the alert closes when the geyser goes idle',
  cloud_disconnect: 'the building loses its internet link and runs on cached plans',
  cloud_reconnect: 'the building syncs again and the cloud replans',
  cold_wave_on: 'inlet water drops to about 6 °C: every heat-up takes longer, so GridGuard starts earlier',
  cold_wave_off: 'inlet water back to 12 °C',
}

function DemoControls({ data, flat, setFlat, run, setRun, refresh, offline }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function go(action) {
    const def = ACTIONS[action]
    setBusy(action)
    setError('')
    try {
      await api.demo(action, def.flat ? flat : undefined)
      setRun(startRun(action, flat, data))
      setTimeout(refresh, 1200)
    } catch (e) {
      setError(`${def.title} failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }
  const active = run && !run.finished
  const b = (action, label, cls = '') => (
    <button className={`btn ${cls} ${run?.action === action && active ? 'running' : ''}`} disabled={!!busy || active}
      title={HINT[action]} onClick={() => go(action)}>{busy === action ? 'Sending…' : label}</button>
  )
  const live = data && (Date.now() - lastSeenMs(data)) / 1000 <= LIVE_SECONDS
  const [open, setOpen] = useState(false)
  const shown = open || active || !!run   // a running demo keeps the drawer open
  return (
    <section className={`kpi demo-controls ${shown ? 'open' : ''}`} data-tour="demo">
      <button className="drawer-head" aria-expanded={shown} aria-controls="demo-tools" onClick={() => setOpen((o) => !o)} disabled={active}>
        <span><span className="eyebrow">Demo tools</span><span className="drawer-sub">pump · fault · internet · weather</span></span>
        <span className="drawer-right"><LiveBadge data={data} offline={offline} /><span className="chev" aria-hidden="true">{shown ? '▴' : '▾'}</span></span>
      </button>
      {shown && <div id="demo-tools" className="drawer-body">
      {!live && !offline && <p className="small demo-off">The demo building isn't sending readings right now, so it can't react to these buttons yet. The badge turns green as soon as readings resume.</p>}
      <p className="tiny dim" style={{ margin: '0 0 12px' }}>These buttons act on the simulated building through AWS IoT Core, so you can watch GridGuard react.</p>
      <div style={{ display: 'grid', gap: 12 }}>
        <div><div className="eyebrow" style={{ marginBottom: 8 }}>Building load</div>
          <div className="row">{b('pump_on', <><Bolt style={{ width: 16 }} /> Water pump ON</>, 'cold')}{b('pump_off', 'Pump OFF')}{b('replan', 'Replan now')}</div>
          <p className="tiny dim" style={{ margin: '6px 0 0' }}>The pump takes 5 kW the geysers can't use. GridGuard moves heating to make room.</p></div>
        <div><div className="eyebrow" style={{ marginBottom: 8 }}>Fault</div>
          <div className="row">
            <select value={flat} onChange={(e) => setFlat(e.target.value)} aria-label="Flat" style={{ width: 96 }}>{FLATS.map((f) => <option key={f}>{f}</option>)}</select>
            {b('inject_fault', 'Simulate stuck thermostat', 'danger')}{b('clear_fault', 'Fix it')}
          </div>
          <p className="tiny dim" style={{ margin: '6px 0 0' }}>Pick a flat (or click its window). Its geyser keeps heating when it should stop, and the admin gets a warning.</p></div>
        <div><div className="eyebrow" style={{ marginBottom: 8 }}>Connectivity</div>
          <div className="row">{b('cloud_disconnect', 'Cut internet')}{b('cloud_reconnect', 'Restore internet')}</div>
          <p className="tiny dim" style={{ margin: '6px 0 0' }}>Without internet, each geyser follows the plan it already saved, so no new peak appears.</p></div>
        <div><div className="eyebrow" style={{ marginBottom: 8 }}>Weather</div>
          <div className="row">{b('cold_wave_on', 'Cold wave')}{b('cold_wave_off', 'Cold wave over')}</div>
          <p className="tiny dim" style={{ margin: '6px 0 0' }}>Colder inlet water means longer heat-ups, so GridGuard starts earlier. The inlet figure is approximate.</p></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {run ? <ActionFeed run={run} onClose={() => setRun(null)} /> : (
        <p className="tiny dim" style={{ margin: '12px 0 0' }}>Press a button: each step is ticked only when live AWS data shows it happened.</p>
      )}
      </div>}
    </section>
  )
}

function TwinTable({ twin }) {
  return (
    <div style={{ maxHeight: 420, overflow: 'auto' }}>
      <table className="data">
        <thead><tr><th>Flat</th><th>State</th><th>kW</th><th>Tank</th><th>Mode</th><th>Plan</th></tr></thead>
        <tbody>{twin.map((t) => (
          <tr key={t.flat_id}><td>{t.flat_id}{t.alert ? ' ⚠' : ''}</td><td>{LABEL[twinClass(t)] || t.state}</td><td>{t.kw}</td><td>{t.tank_l} L</td><td>{t.mode === 'opt_out' ? 'opted out' : 'managed'}</td><td>v{t.plan_version}</td></tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export default function AdminView() {
  const [run, setRun] = useState(null)
  const { data, error, loading, refresh } = usePoll(() => api.metrics(false), run && !run.finished ? 2500 : 8000)
  const [flat, setFlat] = useState('F07')
  const [table, setTable] = useState(false)
  const pulse = useReplanPulse(data)
  const [toast, setToast] = useState(null)
  const [cloudOff, setCloudOff] = useState(false)
  useEffect(() => {
    if (run?.action === 'cloud_disconnect') setCloudOff(true)
    if (run?.action === 'cloud_reconnect') setCloudOff(false)
  }, [run?.action, run?.id])
  useEffect(() => { if (data) setRun((r) => advance(r, data)) }, [data])
  useEffect(() => {
    if (!pulse.key) return undefined
    setToast(`Replanned · ${pulse.flats.length} flat${pulse.flats.length > 1 ? 's' : ''} got new plans`)
    const id = setTimeout(() => setToast(null), 4500)
    return () => clearTimeout(id)
  }, [pulse])
  if (loading && !data) return <main><Skeleton label="Connecting to the building…" rows={['big', 'card', 'card']} /></main>
  if (!data) return (
    <main>
      <StateBox title="Can't reach the building right now" onRetry={refresh}>
        Check your internet connection. The building keeps running on its saved plans meanwhile.
      </StateBox>
    </main>
  )

  const { limits, building, twin = [], open_alerts: alerts = [], load_trace: trace = [] } = data
  const latest = trace.filter((r) => r.total_kw !== null).at(-1)
  const total = latest ? latest.total_kw : null
  const counts = twinCounts(twin)   // one source for tiles, legend and building label
  const heating = counts.heating || 0, queued = counts.queued || 0, paused = counts.paused || 0, optedOut = counts.opt_out || 0
  const over = total != null && total > limits.planning_budget_kw
  const offline = cloudOff && (Date.now() - lastSeenMs(data)) / 1000 > 40
  const seenMs = lastSeenMs(data)
  const stale = seenMs > 0 && (Date.now() - seenMs) / 1000 > LIVE_SECONDS   // numbers below are the last reading, not now
  const paused5 = !seenMs || (Date.now() - seenMs) / 1000 > PAUSE_SECONDS     // feed paused: say so at the top
  const seenIso = seenMs ? new Date(seenMs).toISOString() : null

  return (
    <main>
      {error && <p className="error" role="alert">{error} (showing last data)</p>}
      {paused5 && !offline && (
        <div className="feed-banner" role="status">
          <b>Live feed paused</b>{seenIso ? <> · last reading {fmtTime(seenIso)} IST</> : ' · no readings yet'}.
          <span> The building view and figures below show that reading, not the present.</span>
        </div>
      )}
      <section className="hero">
        <div>
          <div className="panel-head" style={{ marginBottom: 4 }}>
            <div className="eyebrow">Digital twin · 50 flats</div>
            <button className="btn link" onClick={() => setTable((t) => !t)}>{table ? 'Show building' : 'Show as table'}</button>
          </div>
          {table ? <TwinTable twin={twin} /> : (
            <>
              <div style={{ position: 'relative' }} data-tour="tower">
                <Tower twin={twin} totalKw={total} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} selected={flat} onSelect={setFlat}
                  pumpKw={building?.pump_kw ?? 0} offline={offline} sweepKey={pulse.key} flash={pulse.flats} readingAt={stale ? seenIso : null} />
                {toast && <div className="tower-toast" role="status" key={pulse.key}>↻ {toast}</div>}
              </div>
              <TowerLegend twin={twin} />
            </>
          )}
        </div>
        <div className="hero-side">
          <div data-tour="load">
            <div className="eyebrow">{stale ? `Last building reading · ${fmtTime(new Date(seenMs).toISOString())} IST` : 'Building load now'}</div>
            <div className="bignum" style={{ marginTop: 10 }}>
              <span className="v num" style={{ color: over ? '#ff8a95' : undefined }}>{total ?? '–'}</span>
              <span className="u">kW</span>
              <span className="of">/ {limits.planning_budget_kw} budget</span>
            </div>
            <p className="hero-title" style={{ marginTop: 14 }}>
              {total == null ? 'Waiting for building telemetry.' : over
                ? <>Above budget. <em>Pausing eligible heating.</em></>
                : stale ? <><em>{(limits.planning_budget_kw - total).toFixed(1)} kW</em> was spare at that reading.</>
                : <><em>{(limits.planning_budget_kw - total).toFixed(1)} kW</em> spare under the budget.</>}
            </p>
            {building && <p className="muted small" style={{ margin: '8px 0 0' }}>
              Geysers {stale ? 'could use' : 'may use'} up to <b className="mono">{building.headroom_kw} kW</b>{stale ? '' : ' right now'}: {limits.planning_budget_kw} kW budget − {building.base_kw} kW base − {building.pump_kw} kW pump.
            </p>}
            <Forecast f={data.forecast} stale={stale} />
            {building?.cold_wave && !stale && <p className="cold-chip">Cold wave · inlet ≈ {building.inlet_c} °C · heat-ups take longer, so heating starts earlier <span className="dim">(approximate)</span></p>}
          </div>
          {latest && (
            <Meter budget={limits.planning_budget_kw} ceiling={limits.ceiling_kw} parts={[
              { label: 'Base', kw: latest.base_kw ?? 0, color: 'var(--series-1)' },
              { label: 'Pump', kw: latest.pump_kw ?? 0, color: 'var(--series-2)' },
              { label: 'Geysers', kw: latest.geysers_kw ?? 0, color: 'var(--series-3)' },
            ]} />
          )}
          <p className="tiny dim" style={{ margin: 0 }}>Budget {limits.planning_budget_kw} kW = the most GridGuard plans for. Ceiling {limits.ceiling_kw} kW = what the building's supply can safely give.</p>
          <div className="kpis">
            <div className="kpi"><div className="eyebrow"><Flame style={{ width: 12, verticalAlign: -1 }} /> Heating</div><div className="v">{heating}<small>/ {twin.length}</small></div><div className="s">{queued} next slot · {paused} paused</div></div>
            <div className="kpi"><div className="eyebrow">Pump</div><div className="v">{building?.pump_kw ?? 0}<small>kW</small></div><div className="s">{building?.pump_kw ? 'running, capacity adjusted' : 'off'}</div></div>
            <div className={`kpi ${alerts.length ? 'alerting' : ''}`}><div className="eyebrow">Fault alerts</div><div className="v">{alerts.length}</div><div className="s">{alerts.length ? alerts.map((a) => a.flat_id).join(', ') : 'all clear'}</div></div>
            <div className="kpi"><div className="eyebrow">Opted out</div><div className="v">{optedOut}</div><div className="s">on their own timers</div></div>
          </div>
          <DemoControls data={data} flat={flat} setFlat={setFlat} run={run} setRun={setRun} refresh={refresh} offline={offline} />
          <p className="footnote" style={{ margin: 0 }}>Updated {fmtDateTime(data.generated_at)} · click a window to see that flat</p>
        </div>
      </section>

      <LoadChart trace={trace} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} />

      <div className="grid-2">
        <div className="stack">
          <Alerts alerts={alerts} />
          {latest && (
            <PowerRing title={stale ? `Power at the last reading · ${fmtTime(new Date(seenMs).toISOString())} IST` : 'Power right now'} stale={stale}
              budget={limits.planning_budget_kw} ceiling={limits.ceiling_kw}
              parts={[
                { label: 'Base load (lifts, lights, common areas)', kw: latest.base_kw ?? 0, tone: 'dim' },
                { label: 'Water pump', kw: latest.pump_kw ?? 0, tone: 'mid' },
                { label: 'Geysers', kw: latest.geysers_kw ?? 0, tone: 'hot' },
              ]}
              caption={`Marks: ${limits.planning_budget_kw} kW = GridGuard's planning budget · ${limits.ceiling_kw} kW = the supply's safe ceiling.`} />
          )}
        </div>
        <div className="stack">
          <Report />
          <ResidentsPanel />
        </div>
      </div>

      <div data-tour="comparison"><Comparison benchmark={data.benchmark} budgetKw={limits.planning_budget_kw} ceilingKw={limits.ceiling_kw} tariff={limits.tariff_inr_per_kwh} /></div>
      <p className="footnote">Simulated building of 50 flats with virtual geysers. Building figures are planning assumptions, not measured site data.</p>
    </main>
  )
}
