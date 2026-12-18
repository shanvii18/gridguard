import { useState } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtTime } from '../time'

// Stack order bottom→top: uncontrollable base, pump, then the load GridGuard schedules.
export const SERIES_COLORS = { base: '#7b8cde', pump: '#26b0a3', geysers: '#e07a1f' }   // shared with the power gauge
const SERIES = [
  { key: 'base_kw', label: 'Base load', color: SERIES_COLORS.base },
  { key: 'pump_kw', label: 'Water pump', color: SERIES_COLORS.pump },
  { key: 'geysers_kw', label: 'Geysers', color: SERIES_COLORS.geysers },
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

export default function LoadChart({ trace, budgetKw, ceilingKw, stale = false, seenIso = null }) {
  const [table, setTable] = useState(false)
  const data = (trace || []).filter((r) => r.total_kw !== null)
  const peak = data.length ? Math.max(...data.map((d) => d.total_kw)) : null
  // The title says what the chart really holds (e.g. 10 minutes of readings), not a fixed "2 hours".
  const spanMin = data.length > 1 ? Math.round((new Date(data.at(-1).t) - new Date(data[0].t)) / 60000) : 0
  const windowText = !data.length ? 'last 2 hours'
    : spanMin >= 110 ? 'last 2 hours' : `${fmtTime(data[0].t)}–${fmtTime(data.at(-1).t)} IST (${Math.max(spanMin, 1)} min of readings)`
  return (
    <section className={`panel lchart ${stale ? 'stale' : ''}`}>
      <div className="panel-head">
        <div>
          <div className="eyebrow">Over time · {windowText}{stale && seenIso ? ` · feed paused since ${fmtTime(seenIso)} IST` : ''}</div>
          <h2 style={{ marginTop: 6 }}>Building load over time (kW, simulated)</h2>
          <div className="sub">Geysers fill only the space under the {budgetKw} kW budget. {ceilingKw} kW is the supply ceiling.{peak != null && <> Peak in this window: <b className="num">{peak} kW</b>.</>}</div>
        </div>
        {data.length > 0 && <button className="btn link nowrap" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show as table'}</button>}
      </div>
      {data.length === 0 ? (
        <p className="muted">No building readings in the last 2 hours. The chart fills in as soon as the live feed resumes.</p>
      ) : table ? (
        <div style={{ maxHeight: 300, overflow: 'auto' }}>
          <table className="data">
            <thead><tr><th>Time (IST)</th>{SERIES.map((s) => <th key={s.key}>{s.label}</th>)}<th>Total</th></tr></thead>
            <tbody>{data.slice().reverse().map((r) => (
              <tr key={r.t}><td className="mono">{fmtTime(r.t)}</td>{SERIES.map((s) => <td key={s.key}>{r[s.key]}</td>)}<td>{r.total_kw}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ height: 300 }} role="img" aria-label={`Stacked building load. Latest total ${data.at(-1).total_kw} kW against a ${budgetKw} kW budget.`}>
          <ResponsiveContainer>
            <AreaChart data={data} margin={{ top: 22, right: 96, bottom: 0, left: 0 }}>
              <defs>
                {SERIES.map((s) => (
                  <linearGradient key={s.key} id={`lc-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={s.color} stopOpacity={0.75} /><stop offset="1" stopColor={s.color} stopOpacity={0.35} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="t" tickFormatter={fmtTime} stroke="#8592a3" tick={{ fontSize: 12 }} minTickGap={48} tickLine={false} axisLine={{ stroke: '#1e2834' }} />
              <YAxis domain={[0, 80]} ticks={[0, 20, 40, 60, 80]} stroke="#8592a3" tick={{ fontSize: 12 }} width={44} tickLine={false} axisLine={false} tickFormatter={(v) => (v === 80 ? '80 kW' : v)} />
              <Tooltip content={<Tip />} cursor={{ stroke: '#9eabbb', strokeWidth: 1 }} />
              {SERIES.map((s) => (
                <Area key={s.key} type="stepAfter" dataKey={s.key} stackId="1" stroke={s.color} strokeWidth={2}
                  fill={`url(#lc-${s.key})`} isAnimationActive={false} />
              ))}
              <ReferenceLine y={budgetKw} stroke="#d8f3ff" strokeWidth={1.5}
                label={{ value: `${budgetKw} kW budget`, position: 'right', fill: '#d8f3ff', fontSize: 12, dy: 8, fontFamily: 'var(--mono)' }} />
              <ReferenceLine y={ceilingKw} stroke="#ff4d5e" strokeDasharray="2 4"
                label={{ value: `${ceilingKw} kW ceiling`, position: 'right', fill: '#ff8a95', fontSize: 12, dy: -8, fontFamily: 'var(--mono)' }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="legend" aria-hidden={table}>
        {SERIES.map((s) => <span key={s.key}><span className="swatch" style={{ background: s.color }} />{s.label}</span>)}
        <span><span className="swatch" style={{ background: '#d8f3ff', height: 2, verticalAlign: 3 }} />Budget</span>
        <span><span className="swatch" style={{ background: '#ff4d5e', height: 2, verticalAlign: 3 }} />Ceiling</span>
      </div>
    </section>
  )
}
