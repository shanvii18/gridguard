import { useEffect, useState } from 'react'
import Tower from './Tower'
import { BENCH, SHOWCASE } from '../simdata'

/*
  Landing hero for the sign-in screen.
  The story in one loop: an unmanaged morning spikes through the 72 kW supply ceiling; the same morning with
  GridGuard settles under the 68 kW budget. Curves and stats come from the simulation model
  (data/sim.json, written by scripts/export_ui_data.py); nothing here is typed by hand.
*/

const BUDGET = 68
const CEILING = 72

// 05:30 → 09:00 in 5-minute steps, from one simulated morning (5-minute maximum of the building load)
const STEPS = 43
const window_ = (curve) => { const i0 = curve.findIndex((p) => p.t === '05:30'); return curve.slice(i0, i0 + STEPS).map((p) => p.kw) }
const unmanaged = window_(SHOWCASE.curve_unmanaged)
const gridguard = window_(SHOWCASE.curve_gridguard)

const VW = 560, VH = 230, PADL = 34, PADR = 92, PADT = 14, PADB = 26
const x = (i) => PADL + (i / (STEPS - 1)) * (VW - PADL - PADR)
const y = (kw) => PADT + (1 - kw / 100) * (VH - PADT - PADB)
const line = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
const area = (arr) => `${line(arr)} L${x(STEPS - 1)},${y(0)} L${x(0)},${y(0)} Z`
const peakI = unmanaged.indexOf(Math.max(...unmanaged))
const peakKw = Math.round(unmanaged[peakI])

function PeakStory() {
  return (
    <figure className="peak-story" aria-label={`Simulated morning (${SHOWCASE.scenario_id}): without coordination the building peaks near ${peakKw} kW, above the ${CEILING} kW supply ceiling; with GridGuard it stays under the ${BUDGET} kW budget.`}>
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
            <text x={PADL - 8} y={y(kw) + 3} textAnchor="end" className="ps-tick">{kw}</text>
          </g>
        ))}
        {['05:30', '06:30', '07:30', '08:30'].map((t, k) => (
          <text key={t} x={x(k * 12)} y={VH - 6} textAnchor="middle" className="ps-tick">{t}</text>
        ))}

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
          <text x={x(peakI) + 10} y={y(unmanaged[peakI]) + 4} className="ps-lab crit strong">⚡ {peakKw} kW · over the supply</text>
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
        <span className="dim">One simulated morning · modelled, not measured</span>
      </figcaption>
    </figure>
  )
}

function Stat({ value, decimals = 0, prefix = '', suffix, label, tone }) {
  return (
    <div className={`hstat ${tone || ''}`}>
      <div className="v">{prefix}{value.toFixed(decimals)}<small>{suffix}</small></div>
      <div className="l">{label}</div>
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
        <span><b>{e.t}</b><em>{e.s}</em><i className="lev-ex">example</i></span>
      </div>
    </div>
  )
}

// The building follows the same simulated morning as the chart: at its peak minute, first with every geyser
// on its own (red curve), then with GridGuard (orange curve). Which windows glow comes from the model.
const twinAt = (mode) => {
  const on = new Set(SHOWCASE[mode].heating)
  const out = new Set(SHOWCASE.opted_out || [])
  return SHOWCASE.flats.map((id) => ({ flat_id: id, mode: out.has(id) ? 'opt_out' : 'managed',
    state: on.has(id) ? 'heating' : 'idle', kw: on.has(id) ? 2 : 0 }))
}
const TWINS = { unmanaged: twinAt('unmanaged'), gridguard: twinAt('gridguard') }
const HALF_LOOP_MS = 5000   // the chart animation loops every 10 s: no coordination first, GridGuard second

function ModelTower() {
  const [mode, setMode] = useState('unmanaged')
  useEffect(() => {
    const id = setInterval(() => setMode((m) => (m === 'unmanaged' ? 'gridguard' : 'unmanaged')), HALF_LOOP_MS)
    return () => clearInterval(id)
  }, [])
  return (
    <>
      <Tower twin={TWINS[mode]} totalKw={SHOWCASE[mode].kw} compact budgetKw={BUDGET} ceilingKw={CEILING} />
      <div className={`hl-tw-cap ${mode}`}>{mode === 'unmanaged' ? 'All at once' : 'GridGuard'} · {Math.round(SHOWCASE[mode].kw)} kW · <span className="dim">sim</span></div>
    </>
  )
}

export default function HeroLanding() {
  return (
    <section className="hero-landing">
      <div className="aurora" aria-hidden="true"><span className="a1" /><span className="a2" /><span className="a3" /></div>

      <div className="hl-eyebrow"><span className="live-dot" aria-hidden="true" /> Smart hot water for apartment buildings</div>
      <h1 className="hl-title">
        Hot water <span className="shine">on time.</span><br />
        Power <span className="cool">within budget.</span>
      </h1>
      <p className="hl-sub">
        Fifty geysers switching on at 7 a.m. can overload a building's supply. Residents tell GridGuard <b>when</b> they need hot
        water; GridGuard decides <b>when each geyser heats</b>, so everyone is ready and the building stays under budget.
      </p>

      <div className="hl-stage">
        <PeakStory />
        <div className="hl-tower">
          <div className="steam" aria-hidden="true"><i /><i /><i /><i /></div>
          <ModelTower />
          <LiveEvents />
        </div>
      </div>

      <div className="hl-actions">
        <a className="btn primary hl-cta" href="#auth-card">Get started ↓</a>
        <a className="btn ghost hl-try" href="/?demo=admin">Try the demo</a>
        <span className="hl-try-note">sample data, no sign-in</span>
      </div>

      <div className="hl-stats">
        <Stat value={Math.round(BENCH.peakCutVsUnmanagedPct)} prefix="−" suffix="%" label="lower morning peak than no coordination" tone="heat" />
        <Stat value={BENCH.overSupply.gridguard} suffix={` / ${BENCH.mornings}`} label={`mornings over the ${CEILING} kW supply (${BENCH.overSupply.unmanaged} with no coordination)`} tone="cold" />
        <Stat value={BENCH.onTime.gridguard} decimals={1} suffix="%" label="hot water ready on time" tone="good" />
      </div>
      <p className="hl-foot">{BENCH.mornings} simulated mornings × {BENCH.flats} flats, same inputs for every mode · modelled, not measured</p>
    </section>
  )
}
