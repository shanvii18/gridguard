// Live power ring: how much of the building's 68 kW budget is in use right now.
// Real figures only (from /metrics). Orange-on-black, animated "current" around the ring.

const R = 92, C = 120, START = 225, SWEEP = 270 // 270° arc, gap at the bottom

function polar(deg, r = R) {
  const a = (deg - 90) * Math.PI / 180
  return [C + r * Math.cos(a), C + r * Math.sin(a)]
}
function arc(from, to, r = R) {
  const [x1, y1] = polar(from, r), [x2, y2] = polar(to, r)
  return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`
}

/**
 * parts: [{ label, kw, tone }] tone = 'dim' | 'mid' | 'hot'
 * max = scale end (kW). budget/ceiling are drawn as ticks.
 */
export default function PowerRing({ title, parts, budget, ceiling, max = 80, centerLabel, caption, stale }) {
  const total = parts.reduce((s, p) => s + (p.kw || 0), 0)
  const deg = (kw) => START + SWEEP * Math.min(kw, max) / max
  let acc = 0
  const segs = parts.filter((p) => p.kw > 0).map((p) => {
    const a = deg(acc); acc += p.kw; const b = deg(acc)
    return { ...p, a, b: Math.max(b - 1.2, a + 0.5) }
  })
  const over = total > budget
  const tick = (kw, cls, text) => {
    const [x1, y1] = polar(deg(kw), R - 16), [x2, y2] = polar(deg(kw), R + 16), [tx, ty] = polar(deg(kw), R + 30)
    return (
      <g className={cls}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        <text x={tx} y={ty + 4} textAnchor="middle">{text}</text>
      </g>
    )
  }
  return (
    <section className={`panel pring ${over ? 'over' : ''} ${stale ? 'stale' : ''}`}>
      <div className="eyebrow">{title}</div>
      <div className="pring-body">
        <svg viewBox="0 0 240 240" className="pring-svg" role="img"
          aria-label={`${total.toFixed(1)} kW of a ${budget} kW budget`}>
          <defs>
            <radialGradient id="pr-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(255,150,50,.22)" />
              <stop offset="70%" stopColor="rgba(255,150,50,0)" />
            </radialGradient>
          </defs>
          <circle cx={C} cy={C} r={R - 6} fill="url(#pr-glow)" className="pr-breathe" />
          <path d={arc(START, START + SWEEP)} className="pr-track" />
          <path d={arc(deg(budget), deg(max))} className="pr-zone" />
          {total < budget && <path d={arc(deg(total), deg(budget))} className="pr-free" />}
          {segs.map((s, i) => <path key={i} d={arc(s.a, s.b)} className={`pr-seg ${s.tone}`} style={{ animationDelay: `${i * 120}ms` }} />)}
          {total > 0 && <path d={arc(START, deg(total), R + 11)} className="pr-flow" />}
          {tick(budget, 'pr-tick budget', budget)}
          {tick(ceiling, 'pr-tick ceil', ceiling)}
          <text x={C} y={C + 4} textAnchor="middle" className="pr-big">{total.toFixed(1)}</text>
          <text x={C} y={C + 26} textAnchor="middle" className="pr-unit">{centerLabel || `kW of ${budget}`}</text>
        </svg>
        <ul className="pring-legend">
          {parts.map((p) => (
            <li key={p.label}><i className={p.tone} /> {p.label} <b className="mono">{(p.kw || 0).toFixed(1)} kW</b></li>
          ))}
          <li className="sp"><i className="free" /> Spare under budget <b className="mono">{Math.max(0, budget - total).toFixed(1)} kW</b></li>
        </ul>
      </div>
      {caption && <p className="footnote" style={{ margin: 0 }}>{caption}</p>}
    </section>
  )
}
