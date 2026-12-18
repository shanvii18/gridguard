import { useEffect, useRef, useState } from 'react'
import Tower from './Tower'

/*
  Landing hero for the sign-in screen.
  The story in one loop: an unmanaged morning spikes through the 72 kW supply ceiling; the same morning with
  GridGuard settles under the 68 kW budget. The curves are an illustration shaped like a modelled morning
  (labelled as such). Every figure on the landing page comes from BENCH: the 100-morning benchmark results
  (results/summary.json, same rows the admin comparison shows). No other numbers are shown.
*/

// 100 modelled mornings × 50 flats, identical inputs for every mode (benchmark averages; modelled, not measured).
export const BENCH = {
  mornings: 100,
  overSupply: { unmanaged: 95, timer: 95, gridguard: 0 },               // mornings above the 72 kW supply
  peakAvg: { unmanaged: 80.3, timer: 82.2, gridguard: 67.4 },           // kW
  peakWorst: { unmanaged: 96.3, timer: 100.4, gridguard: 70.6 },        // kW
  overBudgetMin: { unmanaged: 34.5, timer: 31.4, gridguard: 0.2 },      // minutes above 68 kW per morning
  onTime: { unmanaged: 76.7, timer: 99.1, gridguard: 99.1 },            // %
  kwh: { unmanaged: 58.7, timer: 58.7, gridguard: 58.5 },               // per morning
  peakCutVsTimerPct: 18.0,
}

const BUDGET = 68
const CEILING = 72

// 05:30 → 09:00 in 5-minute steps
const STEPS = 43
const g = (t, mu, sd) => Math.exp(-((t - mu) ** 2) / (2 * sd * sd))
const minutes = (i) => 330 + i * 5
const base = (m) => 27 + 6 * g(m, 435, 55)
const unmanaged = Array.from({ length: STEPS }, (_, i) => {
  const m = minutes(i)
  return base(m) + 56 * g(m, 405, 13) + 47 * g(m, 450, 13)
})
const gridguard = Array.from({ length: STEPS }, (_, i) => {
  const m = minutes(i)
  return Math.min(base(m) + 33 * g(m, 418, 42), BUDGET - 1.4)
})

const VW = 560, VH = 230, PADL = 34, PADR = 92, PADT = 14, PADB = 26
const x = (i) => PADL + (i / (STEPS - 1)) * (VW - PADL - PADR)
const y = (kw) => PADT + (1 - kw / 100) * (VH - PADT - PADB)
const line = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
const area = (arr) => `${line(arr)} L${x(STEPS - 1)},${y(0)} L${x(0)},${y(0)} Z`
const peakI = unmanaged.indexOf(Math.max(...unmanaged))
const peakKw = Math.round(unmanaged[peakI])

function PeakStory() {
  const fig = useRef(null)
  const [k, setK] = useState(1)   // viewBox units per screen px, so text renders at a real 12 px+
  useEffect(() => {
    const el = fig.current
    if (!el || !('ResizeObserver' in window)) return undefined
    const ro = new ResizeObserver(([e]) => setK(VW / Math.max(1, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <figure className="peak-story" ref={fig} style={{ '--ps-k': k }} aria-label={`Illustration of a modelled morning: without coordination the building peaks near ${peakKw} kW, above the ${CEILING} kW supply ceiling; with GridGuard it stays under the ${BUDGET} kW budget.`}>
      <svg viewBox={`0 0 ${VW} ${VH}`} role="img" aria-hidden="true">
        <defs>
          <linearGradient id="ps-gg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffb347" stopOpacity=".55" />
            <stop offset="1" stopColor="#ff7a1a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ps-un" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ff4d5e" stopOpacity=".28" />
            <stop offset="1" stopColor="#ff4d5e" stopOpacity="0" />
          </linearGradient>
          <filter id="ps-glow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
        </defs>

        {[0, 25, 50, 75, 100].map((kw) => (
          <g key={kw}>
            <line x1={PADL} x2={VW - PADR} y1={y(kw)} y2={y(kw)} stroke="#1c2530" />
            <text x={PADL - 8} y={y(kw) + 3} textAnchor="end" className="ps-tick">{kw === 100 ? 'kW' : kw}</text>
          </g>
        ))}
        {['05:30', '06:30', '07:30', '08:30'].map((t, i) => (
          <text key={t} x={x(i * 12)} y={VH - 6} textAnchor="middle" className="ps-tick">{t}</text>
        ))}
        <text x={VW - PADR} y={VH - 6} textAnchor="start" className="ps-tick" dx="6">IST</text>

        {/* limits */}
        <line x1={PADL} x2={VW - PADR} y1={y(CEILING)} y2={y(CEILING)} stroke="#ff4d5e" strokeDasharray="3 5" strokeWidth="1.3" />
        <text x={VW - PADR + 8} y={y(CEILING) - 2} className="ps-lab crit">{CEILING} kW supply</text>
        <line className="ps-budget-glow" x1={PADL} x2={VW - PADR} y1={y(BUDGET)} y2={y(BUDGET)} stroke="#9fe0ff" strokeWidth="5" filter="url(#ps-glow)" />
        <line x1={PADL} x2={VW - PADR} y1={y(BUDGET)} y2={y(BUDGET)} stroke="#e8f8ff" strokeWidth="1.3" />
        <text x={VW - PADR + 8} y={y(BUDGET) + 12} className="ps-lab cold">{BUDGET} kW budget</text>

        {/* unmanaged */}
        <path className="ps-un-area" d={area(unmanaged)} fill="url(#ps-un)" />
        <path className="ps-un" d={line(unmanaged)} pathLength="1" fill="none" stroke="#ff6b78" strokeWidth="2" strokeLinejoin="round" />
        <g className="ps-trip">
          <circle cx={x(peakI)} cy={y(unmanaged[peakI])} r="5" fill="#ff4d5e" />
          <circle className="ps-ring" cx={x(peakI)} cy={y(unmanaged[peakI])} r="5" fill="none" stroke="#ff4d5e" strokeWidth="2" />
          <text x={x(peakI) + 10} y={y(unmanaged[peakI]) + 4} className="ps-lab crit strong">⚡ {peakKw} kW · supply trips</text>
        </g>

        {/* GridGuard */}
        <path className="ps-gg-area" d={area(gridguard)} fill="url(#ps-gg)" />
        <path className="ps-gg-glow" d={line(gridguard)} pathLength="1" fill="none" stroke="#ffad3b" strokeWidth="6" filter="url(#ps-glow)" />
        <path className="ps-gg" d={line(gridguard)} pathLength="1" fill="none" stroke="#ffc46b" strokeWidth="2.4" strokeLinejoin="round" />
        <text className="ps-gg-lab ps-lab heat strong" x={x(30)} y={y(gridguard[30]) - 10}>GridGuard · under budget</text>
      </svg>
      <figcaption>
        <span><i className="sw un" />Every geyser on at once</span>
        <span><i className="sw gg" />Same hot water, scheduled by GridGuard</span>
        <span className="dim">Illustration of a modelled morning</span>
      </figcaption>
    </figure>
  )
}

function Stat({ value, suffix, label, sub, tone, big = false }) {
  return (
    <div className={`hstat ${tone || ''} ${big ? 'big' : ''}`}>
      <div className="v">{value}<small>{suffix}</small></div>
      <div className="l">{label}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  )
}

const EVENTS = [
  { ic: '♨', t: 'F07 · hot by 07:30', s: 'heating 06:41 → 07:09' },
  { ic: '⚡', t: 'Water pump ON', s: 'replanned in seconds · still under 68 kW' },
  { ic: '↻', t: 'F23 delayed today', s: 'tomorrow someone else waits' },
  { ic: '⚠', t: 'F31 stuck thermostat?', s: 'energy 1.3× the physics model' },
  { ic: '☁', t: 'Cloud offline', s: 'geysers keep their cached plan' },
]

function LiveEvents() {
  const [k, setK] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setK((n) => n + 1), 2600)
    return () => clearInterval(id)
  }, [])
  const e = EVENTS[k % EVENTS.length]
  return (
    <div className="live-events" aria-hidden="true">
      <div key={k} className="lev">
        <span className="lev-ic">{e.ic}</span>
        <span><b>{e.t}</b><em>{e.s}</em></span>
      </div>
    </div>
  )
}

export default function HeroLanding() {
  return (
    <section className="hero-landing">
      <div className="aurora" aria-hidden="true"><span className="a1" /><span className="a2" /><span className="a3" /></div>

      <div className="hl-eyebrow"><span className="live-dot" aria-hidden="true" /> For apartment societies and building managers</div>
      <h1 className="hl-title">
        Hot water <span className="shine">on time.</span><br />
        Power <span className="cool">within budget.</span>
      </h1>
      <p className="hl-sub">
        Fifty geysers switching on around 7 a.m. can push a building past its power supply. Residents tell GridGuard <b>when</b> they
        need hot water; GridGuard decides <b>when each geyser heats</b>, so water is hot on time and the building stays under its
        power budget. No slot booking, no penalties.
      </p>

      <div className="hl-proof">
        <Stat big value={`0 / ${BENCH.mornings}`} label={`mornings above the ${CEILING} kW supply with GridGuard`}
          sub={`${BENCH.overSupply.unmanaged} / ${BENCH.mornings} with no coordination · ${BENCH.overSupply.timer} / ${BENCH.mornings} with individual timers`} tone="cold" />
        <Stat value={`−${Math.round(BENCH.peakCutVsTimerPct)}`} suffix="%" label="average morning peak vs individual timers"
          sub={`${BENCH.peakAvg.timer} → ${BENCH.peakAvg.gridguard} kW`} tone="heat" />
        <Stat value={BENCH.onTime.gridguard} suffix="%" label="hot water on time" sub="same comfort as individual timers" />
      </div>

      <div className="hl-stage">
        <PeakStory />
        <div className="hl-tower">
          <div className="steam" aria-hidden="true"><i /><i /><i /><i /></div>
          <Tower ambient compact budgetKw={BUDGET} ceilingKw={CEILING} />
          <LiveEvents />
        </div>
      </div>

      <a className="btn primary hl-cta" href="#auth-card">Get started ↓</a>
      <p className="hl-foot">Benchmark: {BENCH.mornings} simulated mornings × 50 flats, identical inputs for every mode. Modelled, not measured.</p>
    </section>
  )
}
