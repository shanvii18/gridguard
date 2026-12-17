import { Bar, BarChart, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const MODES = [
  { key: 'unmanaged', label: 'Unmanaged' },
  { key: 'timer', label: 'Individual timers' },
  { key: 'gridguard', label: 'GridGuard' },
]

function Tip({ active, payload }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  return (
    <div className="chart-tooltip">
      <div className="t">{r.label}</div>
      <div>Average peak: <b className="num">{r.peak_kw_avg} kW</b></div>
      <div>Worst peak: <b className="num">{r.peak_kw_worst} kW</b></div>
      <div>On time: <b className="num">{r.on_time_pct_avg}%</b></div>
    </div>
  )
}

/** Playbook #06 live comparison + slide 12 evidence: same seeded mornings for all three modes. */
export default function Comparison({ benchmark, budgetKw, ceilingKw }) {
  const rows = MODES.filter((m) => benchmark?.modes?.[m.key]).map((m) => ({ ...m, ...benchmark.modes[m.key] }))
  if (!rows.length) {
    return (
      <div className="card">
        <h2>Unmanaged vs individual timers vs GridGuard</h2>
        <p className="muted">No benchmark results yet. Run the 100-morning benchmark to fill this in.</p>
      </div>
    )
  }
  const red = benchmark.peak_reduction_vs_unmanaged_pct
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Unmanaged vs individual timers vs GridGuard</h2>
          <p className="muted small">Average morning peak (kW) · {benchmark.scenarios} seeded mornings, identical requests, tanks and base-load traces.</p>
        </div>
        {red !== undefined && (
          <div className="stat" style={{ textAlign: 'right' }}>
            <div className="value">{red}%<span className="unit">lower peak</span></div>
            <div className="sub">GridGuard vs unmanaged, average</div>
          </div>
        )}
      </div>
      <div style={{ height: 220 }} role="img" aria-label={rows.map((r) => `${r.label} average peak ${r.peak_kw_avg} kW`).join('; ')}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 24, right: 90, bottom: 0, left: 0 }} barCategoryGap="30%">
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="label" stroke="var(--text-secondary)" tick={{ fontSize: 12 }} />
            <YAxis stroke="var(--text-secondary)" tick={{ fontSize: 12 }} width={36}
              domain={[0, Math.ceil(Math.max(ceilingKw + 8, ...rows.map((r) => r.peak_kw_avg + 8)) / 10) * 10]} />
            <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-2)' }} />
            <Bar dataKey="peak_kw_avg" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={64} isAnimationActive={false}>
              <LabelList dataKey="peak_kw_avg" position="insideTop" offset={8} formatter={(v) => `${v} kW`} fill="#ffffff" fontSize={12} fontWeight={600} />
            </Bar>
            <ReferenceLine y={budgetKw} stroke="var(--text-secondary)" strokeDasharray="6 4"
              label={{ value: `${budgetKw} kW budget`, position: 'right', fill: 'var(--text-secondary)', fontSize: 12, dy: 8 }} />
            <ReferenceLine y={ceilingKw} stroke="var(--critical)" strokeDasharray="2 3"
              label={{ value: `${ceilingKw} kW ceiling`, position: 'right', fill: 'var(--text-primary)', fontSize: 12, dy: -8 }} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="data" style={{ marginTop: 12 }}>
        <thead>
          <tr><th>Mode</th><th>Avg peak</th><th>Worst peak</th><th>Min above limit</th><th>On time</th><th>Energy</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.key === 'gridguard' ? 'highlight' : ''}>
              <td>{r.label}</td><td>{r.peak_kw_avg} kW</td><td>{r.peak_kw_worst} kW</td>
              <td>{r.over_limit_min_avg}</td><td>{r.on_time_pct_avg}%</td><td>{r.kwh_avg} kWh</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="footnote" style={{ marginTop: 8 }}>
        Averages per morning from the simulator benchmark (modelled, not measured). Energy is similar across modes because
        GridGuard shifts when geysers heat. It does not reduce how much water is heated.
      </p>
    </div>
  )
}
