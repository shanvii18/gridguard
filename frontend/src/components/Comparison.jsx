import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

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

/** Playbook #06 live comparison + #08 impact metrics + #12 benchmark: same seeded mornings for all modes. */
export default function Comparison({ benchmark, budgetKw, ceilingKw, tariff }) {
  const rows = MODES.filter((m) => benchmark?.modes?.[m.key]).map((m) => ({ ...m, ...benchmark.modes[m.key] }))
  if (!rows.length) {
    return (
      <section className="panel">
        <h2>Unmanaged vs individual timers vs GridGuard</h2>
        <p className="muted">No benchmark results yet. Run the 100-morning benchmark and upload it.</p>
      </section>
    )
  }
  const redT = benchmark.peak_reduction_vs_timer_pct          // headline: vs individual timers (both are "managed")
  const g = benchmark.modes.gridguard, t = benchmark.modes.timer, u = benchmark.modes.unmanaged
  // Every figure below comes from the uploaded benchmark rows; nothing is computed here.
  const wins = t ? [
    ['Average peak', t.peak_kw_avg, g.peak_kw_avg, 'kW'],
    ['Worst morning', t.peak_kw_worst, g.peak_kw_worst, 'kW'],
    ['Minutes above budget', t.over_limit_min_avg, g.over_limit_min_avg, 'min / morning'],
  ] : []
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <div className="eyebrow">Same mornings, different strategies (modelled) · {benchmark.scenarios} simulated mornings</div>
          <h2 style={{ marginTop: 6 }}>GridGuard vs individual timers <span className="muted" style={{ fontWeight: 400 }}>(and no coordination)</span></h2>
          <div className="sub">Same ready-by times, tanks, base-load and pump traces for every mode. Modelled, not measured.</div>
        </div>
        {redT !== undefined && (
          <div style={{ textAlign: 'right' }}>
            <div className="bignum" style={{ justifyContent: 'flex-end' }}><span className="v num" style={{ fontSize: 56, color: 'var(--heat)' }}>{redT}%</span></div>
            <div className="small muted">lower average peak than individual timers</div>
          </div>
        )}
      </div>
      {wins.length > 0 && (
        <div className="vs-row" aria-label="GridGuard compared with individual timers">
          {wins.map(([k, before, after, unit]) => (
            <div key={k} className="vs">
              <div className="eyebrow">{k}</div>
              <div className="vs-nums"><span className="before num">{before}</span><span className="arrow" aria-hidden="true">→</span><span className="after num">{after}</span><span className="unit">{unit}</span></div>
              <div className="tiny dim">individual timers → GridGuard</div>
            </div>
          ))}
        </div>
      )}
      <div className="grid-2" style={{ alignItems: 'center' }}>
        <div style={{ height: 250 }} role="img" aria-label={rows.map((r) => `${r.label} average peak ${r.peak_kw_avg} kW`).join('; ')}>
          <ResponsiveContainer>
            <BarChart data={rows} margin={{ top: 22, right: 92, bottom: 0, left: 0 }} barCategoryGap="28%">
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="label" stroke="#8592a3" tick={{ fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#1e2834' }} />
              <YAxis stroke="#8592a3" tick={{ fontSize: 11 }} width={34} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} />
              <Tooltip content={<Tip />} cursor={{ fill: 'rgba(255,255,255,.03)' }} />
              <Bar dataKey="peak_kw_avg" radius={[4, 4, 0, 0]} maxBarSize={72} isAnimationActive={false}>
                {rows.map((r) => <Cell key={r.key} fill={r.key === 'gridguard' ? '#e07a1f' : '#46546a'} />)}
                <LabelList dataKey="peak_kw_avg" position="insideTop" offset={10} formatter={(v) => `${v} kW`} fill="#ffffff" fontSize={12} fontWeight={600} />
              </Bar>
              <ReferenceLine y={budgetKw} stroke="#d8f3ff" strokeWidth={1.5}
                label={{ value: `${budgetKw} kW budget`, position: 'right', fill: '#d8f3ff', fontSize: 11, dy: 8, fontFamily: 'var(--mono)' }} />
              <ReferenceLine y={ceilingKw} stroke="#ff4d5e" strokeDasharray="2 4"
                label={{ value: `${ceilingKw} kW ceiling`, position: 'right', fill: '#ff8a95', fontSize: 11, dy: -8, fontFamily: 'var(--mono)' }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="eyebrow">Hot water on time</div><div className="v">{g.on_time_pct_avg}<small>%</small></div><div className="s">same as individual timers ({t?.on_time_pct_avg}%); unmanaged {u?.on_time_pct_avg}%. GridGuard keeps comfort while cutting the peak.</div></div>
          <div className="kpi"><div className="eyebrow">Energy</div><div className="v">{g.kwh_avg}<small>kWh</small></div><div className="s">about the same in every mode: the same water is heated, only the timing moves</div></div>
        </div>
      </div>
      <table className="data" style={{ marginTop: 16 }}>
        <thead>
          <tr><th>Mode</th><th>Avg peak</th><th>Worst peak</th><th>Min above budget</th><th>On time</th><th>Energy</th>{tariff ? <th>Modelled cost</th> : null}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.key === 'gridguard' ? 'highlight' : ''}>
              <td>{r.label}</td><td>{r.peak_kw_avg} kW</td><td>{r.peak_kw_worst} kW</td>
              <td>{r.over_limit_min_avg}</td><td>{r.on_time_pct_avg}%</td><td>{r.kwh_avg} kWh</td>
              {tariff ? <td>₹{Math.round(r.kwh_avg * tariff)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="footnote">
        Averages per morning from 100 simulated mornings (modelled, not measured). Energy and cost are similar across modes because GridGuard
        shifts <i>when</i> geysers heat, not how much water is heated; the gain is the peak the building's supply has to carry.
        {tariff ? ` Cost uses a scenario tariff of ₹${tariff}/kWh (assumption, not a bill).` : ''}
      </p>
    </section>
  )
}
