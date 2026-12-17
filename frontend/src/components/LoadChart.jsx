import { useState } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtTime } from '../time'

// Stack order bottom→top: uncontrollable base, pump, then the load GridGuard schedules.
const SERIES = [
  { key: 'base_kw', label: 'Base load', color: 'var(--series-1)' },
  { key: 'pump_kw', label: 'Water pump', color: 'var(--series-2)' },
  { key: 'geysers_kw', label: 'Geysers (scheduled)', color: 'var(--series-3)' },
]

function Tip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <div className="chart-tooltip">
      <div className="t">{fmtTime(label)} IST</div>
      {SERIES.slice().reverse().map((s) => (
        <div key={s.key}><span className="swatch" style={{ background: s.color }} />{s.label}: <b className="num">{row[s.key] ?? '-'} kW</b></div>
      ))}
      <div style={{ marginTop: 4 }}>Total: <b className="num">{row.total_kw ?? '-'} kW</b></div>
    </div>
  )
}

export default function LoadChart({ trace, budgetKw, ceilingKw }) {
  const [table, setTable] = useState(false)
  const data = (trace || []).filter((r) => r.total_kw !== null)
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Building load (kW), last 2 hours</h2>
          <p className="muted small">Kept under the {budgetKw} kW planning budget. {ceilingKw} kW is the simulation ceiling.</p>
        </div>
        <button className="btn link" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show as table'}</button>
      </div>
      {data.length === 0 ? (
        <p className="muted">No building telemetry in the last 2 hours. Start the simulator.</p>
      ) : table ? (
        <div style={{ maxHeight: 280, overflow: 'auto' }}>
          <table className="data">
            <thead><tr><th>Time (IST)</th>{SERIES.map((s) => <th key={s.key}>{s.label}</th>)}<th>Total</th></tr></thead>
            <tbody>{data.slice().reverse().map((r) => (
              <tr key={r.t}><td>{fmtTime(r.t)}</td>{SERIES.map((s) => <td key={s.key}>{r[s.key]}</td>)}<td>{r.total_kw}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ height: 280 }} role="img" aria-label={`Stacked building load. Latest total ${data.at(-1).total_kw} kW against a ${budgetKw} kW budget.`}>
          <ResponsiveContainer>
            <AreaChart data={data} margin={{ top: 24, right: 90, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="t" tickFormatter={fmtTime} stroke="var(--text-secondary)" tick={{ fontSize: 12 }} minTickGap={40} />
              <YAxis domain={[0, Math.ceil(Math.max(ceilingKw + 8, ...data.map((d) => d.total_kw + 4)) / 10) * 10]} stroke="var(--text-secondary)"
                tick={{ fontSize: 12 }} width={36} />
              <Tooltip content={<Tip />} cursor={{ stroke: 'var(--text-secondary)', strokeWidth: 1 }} />
              {SERIES.map((s) => (
                <Area key={s.key} type="stepAfter" dataKey={s.key} stackId="1" stroke={s.color} strokeWidth={2}
                  fill={s.color} fillOpacity={0.55} isAnimationActive={false} />
              ))}
              <ReferenceLine y={budgetKw} stroke="var(--text-secondary)" strokeDasharray="6 4"
                label={{ value: `${budgetKw} kW budget`, position: 'right', fill: 'var(--text-secondary)', fontSize: 12, dy: 8 }} />
              <ReferenceLine y={ceilingKw} stroke="var(--critical)" strokeDasharray="2 3"
                label={{ value: `${ceilingKw} kW ceiling`, position: 'right', fill: 'var(--text-primary)', fontSize: 12, dy: -8 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="legend" aria-hidden={table}>
        {SERIES.map((s) => <span key={s.key}><span className="swatch" style={{ background: s.color }} />{s.label}</span>)}
      </div>
    </div>
  )
}
