import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const MODES = [
  { key: 'unmanaged', label: 'Without GridGuard', short: 'Without' },
  { key: 'timer', label: 'Individual timers', short: 'Timers' },
  { key: 'gridguard', label: 'GridGuard', short: 'GridGuard' },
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
        <h2>Without GridGuard vs individual timers vs GridGuard</h2>
        <p className="muted">No benchmark results yet. Run the 100-morning benchmark and upload it.</p>
      </section>
    )
  }
  const red = benchmark.peak_reduction_vs_unmanaged_pct
  const narrow = typeof window !== 'undefined' && window.innerWidth < 560
  return (
    <section className="panel">
      <div className="panel-head cmp-head">
        <div>
          <div className="eyebrow">Benchmark · {benchmark.scenarios} seeded mornings · identical inputs</div>
          <h2 style={{ marginTop: 6 }}>Without GridGuard vs individual timers vs GridGuard</h2>
          <div className="sub">Same ready-by times, tanks, base-load and pump traces for every mode. Modelled, not measured.</div>
        </div>
        {red !== undefined && (
          <div className="cmp-big">
            <div className="bignum"><span className="v num" style={{ fontSize: 56, color: 'var(--heat)' }}>{red}%</span></div>
            <div className="small muted">lower average peak than without GridGuard</div>
          </div>
        )}
      </div>
      <div className="grid-2" style={{ alignItems: 'center' }}>
        <div style={{ height: 250 }} role="img" aria-label={rows.map((r) => `${r.label} average peak ${r.peak_kw_avg} kW`).join('; ')}>
          <ResponsiveContainer>
            <BarChart data={rows} margin={{ top: 22, right: 92, bottom: 0, left: 0 }} barCategoryGap="28%">
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey={narrow ? 'short' : 'label'} stroke="#6c7a8c" tick={{ fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#1e2834' }} />
              <YAxis stroke="#6c7a8c" tick={{ fontSize: 11 }} width={34} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} />
              <Tooltip content={<Tip />} cursor={{ fill: 'rgba(255,255,255,.03)' }} />
              <Bar dataKey="peak_kw_avg" radius={[4, 4, 0, 0]} maxBarSize={72} isAnimationActive={false}>
                {rows.map((r) => <Cell key={r.key} fill={r.key === 'gridguard' ? '#e07a1f' : '#46546a'} />)}
                <LabelList dataKey="peak_kw_avg" position="insideTop" offset={10} formatter={(v) => (narrow ? `${v}` : `${v} kW`)} fill="#ffffff" fontSize={12} fontWeight={600} />
              </Bar>
              <ReferenceLine y={budgetKw} stroke="#d8f3ff" strokeWidth={1.5}
                label={{ value: `${budgetKw} kW budget`, position: 'right', fill: '#d8f3ff', fontSize: 11, dy: 8, fontFamily: 'var(--mono)' }} />
              <ReferenceLine y={ceilingKw} stroke="#ff4d5e" strokeDasharray="2 4"
                label={{ value: `${ceilingKw} kW ceiling`, position: 'right', fill: '#ff8a95', fontSize: 11, dy: -8, fontFamily: 'var(--mono)' }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="cmp-table">
          <table className="data">
          <thead>
            <tr><th>Mode</th><th>Avg peak</th><th>Worst peak</th><th>Min over budget</th><th>On time</th><th>Energy</th></tr>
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
        </div>
      </div>
      {tariff ? <WhyBill rows={rows} tariff={tariff} ceilingKw={ceilingKw} /> : null}
      <p className="footnote">
        Averages per morning from the simulator benchmark (modelled, not measured). GridGuard shifts <i>when</i> geysers heat, not how much
        water is heated, so the energy is the same; the gain is the peak the building's supply has to carry.
      </p>
    </section>
  )
}

/* Why the bill barely moves: the electricity bill is per unit (kWh), and every strategy heats the same water.
   What changes is the peak (kW) the building's supply must carry. */
function WhyBill({ rows, tariff, ceilingKw }) {
  const cost = rows.map((r) => r.kwh_avg * tariff)
  const lo = Math.round(Math.min(...cost)), hi = Math.round(Math.max(...cost))
  const by = Object.fromEntries(rows.map((r) => [r.key, r]))
  const worstOther = Math.max(...rows.filter((r) => r.key !== 'gridguard').map((r) => r.peak_kw_worst))
  return (
    <div className="why-bill">
      <div className="wb-col">
        <div className="eyebrow">Energy bill per morning</div>
        <div className="wb-v">₹{lo === hi ? lo : `${lo}–${hi}`}</div>
        <p>About the same in every mode: the bill counts <b>units (kWh)</b>, and the same water gets heated. Tariff ₹{tariff}/kWh is an assumption.</p>
      </div>
      <div className="wb-col hot">
        <div className="eyebrow">Peak the supply must carry</div>
        <div className="wb-v">{by.gridguard?.peak_kw_worst} <small>kW</small> <span className="wb-vs">vs {worstOther} kW</span></div>
        <p>This is what changes. On the worst simulated morning GridGuard stays under the {ceilingKw} kW supply; without it the building needs far more than the supply allows.</p>
      </div>
    </div>
  )
}
