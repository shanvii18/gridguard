// The one "right now" figure: building power against the 68 kW budget and 72 kW ceiling.
// Real figures only. Colours match the load chart legend (base / pump / geysers), and every
// colour also has a text label and value, so nothing is told by colour alone.
import { useTicker } from '../useTicker'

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
 * parts: [{ label, kw, color, keep? }]  (a part with 0 kW is hidden unless keep)
 * children: the sentence under the ring (e.g. "12.8 kW spare under the budget").
 */
export default function PowerRing({ title, parts, budget, ceiling, max = 80, centerLabel, caption, stale, big = false, children, tag }) {
  const total = parts.reduce((s, p) => s + (p.kw || 0), 0)
  const noData = parts.length === 0   // no reading to show: a dash, never a made-up 0.0 kW
  const shown = useTicker(Math.round(total * 10) / 10)
  const deg = (kw) => START + SWEEP * Math.min(Math.max(kw, 0), max) / max
  let acc = 0
  const segs = parts.filter((p) => p.kw > 0).map((p) => {
    const a = deg(acc); acc += p.kw; const b = deg(acc)
    return { ...p, a, b: Math.max(b - 1.2, a + 0.5) }
  })
  const over = total > budget
  const tick = (kw, cls, text) => {
    const d = deg(kw)
    const [x1, y1] = polar(d, R + 10), [x2, y2] = polar(d, R + 20), [tx, ty] = polar(d, R + 32)
    return (
      <g className={cls}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        <text x={tx} y={ty + 4} textAnchor={tx > C + 4 ? 'start' : tx < C - 4 ? 'end' : 'middle'}>{text}</text>
      </g>
    )
  }
  const legend = parts.filter((p) => p.kw > 0 || p.keep)
  return (
    <section className={`panel pring ${big ? 'big' : ''} ${over ? 'over' : ''} ${stale ? 'stale' : ''}`}>
      <div className="panel-head">
        <div className="eyebrow">{title}</div>
        {tag}
      </div>
      <div className="pring-body">
        <svg viewBox="-18 -14 340 262" className="pring-svg" role="img"
          aria-label={noData ? `No recent building reading; budget ${budget} kW, ceiling ${ceiling} kW` : `${total.toFixed(1)} kW in use; budget ${budget} kW, ceiling ${ceiling} kW`}>
          <defs>
            <radialGradient id="pr-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(255,150,50,.20)" />
              <stop offset="70%" stopColor="rgba(255,150,50,0)" />
            </radialGradient>
          </defs>
          <circle cx={C} cy={C} r={R - 8} fill="url(#pr-glow)" className="pr-breathe" />
          <path d={arc(START, START + SWEEP)} className="pr-track" />
          <path d={arc(deg(budget), deg(max))} className="pr-zone" />
          {!noData && total < budget && <path d={arc(deg(total), deg(budget))} className="pr-free" />}
          {segs.map((s, i) => <path key={s.label} d={arc(s.a, s.b)} className="pr-seg" stroke={s.color}
            style={{ animationDelay: `${i * 120}ms`, filter: s.glow ? `drop-shadow(0 0 6px ${s.color})` : undefined }} />)}
          {total > 0 && <path d={arc(START, deg(total), R - 13)} className="pr-flow" />}
          {tick(budget, 'pr-tick budget', `${budget} budget`)}
          {tick(ceiling, 'pr-tick ceil', `${ceiling} ceiling`)}
          <text x={C} y={C + 8} textAnchor="middle" className="pr-big">{noData || shown == null ? '–' : shown.toFixed(1)}</text>
          <text x={C} y={C + 32} textAnchor="middle" className="pr-unit">{centerLabel || 'kW in use'}</text>
        </svg>
        <div className="pring-side">
          {children}
          <ul className="pring-legend">
            {legend.map((p) => (
              <li key={p.label}><i style={{ background: p.color }} /> {p.label} <b className="mono">{(p.kw || 0).toFixed(1)} kW</b></li>
            ))}
            {!noData && <li className="sp"><i className="free" /> Spare under the {budget} kW budget <b className="mono">{Math.max(0, budget - total).toFixed(1)} kW</b></li>}
          </ul>
        </div>
      </div>
      {caption && <p className="footnote" style={{ margin: 0 }}>{caption}</p>}
    </section>
  )
}
