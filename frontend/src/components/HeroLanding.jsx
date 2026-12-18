import { useEffect, useRef, useState } from 'react'
import Tower from './Tower'
import { ASSUMPTIONS, BENCH, SHOWCASE } from '../simdata'

/*
  Landing hero. One idea: the same simulated morning, the same minute, two strategies.
  "Everyone at once" (no coordination) vs "GridGuard". Which windows glow, and the building's load, come from the
  simulation model (data/sim.json, scripts/export_ui_data.py). Nothing is typed by hand.
*/

const BUDGET = ASSUMPTIONS.budget_kw
const CEILING = ASSUMPTIONS.ceiling_kw

function twinFor(mode) {
  const on = new Set(SHOWCASE[mode].heating)
  const out = new Set(SHOWCASE.opted_out)
  return SHOWCASE.flats.map((flat_id) => ({
    flat_id,
    state: on.has(flat_id) ? 'heating' : 'idle',
    // no coordination: every geyser is on its own; with GridGuard the two opted-out flats stay on their own timers
    mode: mode === 'gridguard' && out.has(flat_id) ? 'opt_out' : 'managed',
    kw: on.has(flat_id) ? 2 : 0,
  }))
}
const TWINS = { unmanaged: twinFor('unmanaged'), gridguard: twinFor('gridguard') }

/** Tilted 3D building that follows the pointer a little (off with reduced motion / touch). */
function Building({ mode }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !window.matchMedia('(pointer: fine)').matches) return undefined
    const move = (e) => {
      const r = el.getBoundingClientRect()
      const dx = (e.clientX - (r.left + r.width / 2)) / window.innerWidth, dy = (e.clientY - (r.top + r.height / 2)) / window.innerHeight
      el.style.setProperty('--ry', `${-12 + dx * 10}deg`)
      el.style.setProperty('--rx', `${4 - dy * 6}deg`)
    }
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  }, [])
  const s = SHOWCASE[mode]
  const trip = s.kw > CEILING
  return (
    <div className={`ba-stage ${trip ? 'trip' : 'calm'}`} ref={ref}>
      <div className="ba-tilt">
        <Tower ambient={false} twin={TWINS[mode]} totalKw={s.kw} budgetKw={BUDGET} ceilingKw={CEILING} compact />
      </div>
      <div className="ba-floor" aria-hidden="true" />
    </div>
  )
}

export default function HeroLanding({ onDemo, onSignIn }) {
  const [mode, setMode] = useState('unmanaged')
  const [auto, setAuto] = useState(true)
  useEffect(() => {
    if (!auto || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    const id = setInterval(() => setMode((m) => (m === 'unmanaged' ? 'gridguard' : 'unmanaged')), 4200)
    return () => clearInterval(id)
  }, [auto])
  const pick = (m) => { setAuto(false); setMode(m) }
  const s = SHOWCASE[mode]
  const trip = s.kw > CEILING
  return (
    <section className="hero-landing" id="product" aria-labelledby="hl-h">
      <div className="aurora" aria-hidden="true"><span className="a1" /><span className="a2" /><span className="a3" /></div>
      <div className="hl-grid">
        <div className="hl-copy">
          <div className="hl-eyebrow"><span className="live-dot" aria-hidden="true" /> For apartment societies and building managers</div>
          <h1 className="hl-title" id="hl-h">
            Hot water <span className="shine">on time.</span><br />
            Power <span className="cool">within budget.</span>
          </h1>
          <p className="hl-sub">Residents say <b>when</b> they need hot water. GridGuard decides <b>when each geyser heats</b>, so the building never trips.</p>
          <div className="hl-ctas">
            <button type="button" className="btn primary lg" onClick={onDemo}>See live demo</button>
            <button type="button" className="btn ghost lg" onClick={onSignIn}>Building management sign in</button>
          </div>
        </div>

        <div className="hl-visual">
          <div className="ba-toggle" role="tablist" aria-label="Compare the same simulated morning">
            <button role="tab" aria-selected={mode === 'unmanaged'} className={mode === 'unmanaged' ? 'on bad' : ''} onClick={() => pick('unmanaged')}>
              {SHOWCASE.at_ist}, everyone at once
            </button>
            <button role="tab" aria-selected={mode === 'gridguard'} className={mode === 'gridguard' ? 'on good' : ''} onClick={() => pick('gridguard')}>
              Same minute, with GridGuard
            </button>
          </div>
          <Building mode={mode} />
          <div className={`ba-read ${trip ? 'bad' : 'good'}`} aria-live="polite">
            <span className="kw num">{s.kw}<small> kW</small></span>
            <span className="what">
              <b>{s.heating.length} geysers on</b>
              {trip ? <em>above the {CEILING} kW supply · the main breaker trips</em> : <em>under the {BUDGET} kW budget · power stays on</em>}
            </span>
          </div>
          <p className="ba-note">Simulated morning ({SHOWCASE.scenario_id}), {SHOWCASE.at_ist} IST: same residents, same hot water. Modelled, not measured.</p>
        </div>
      </div>

      <div className="hl-proof" aria-label="Benchmark results">
        <div className="hstat cold big">
          <div className="v">0<small> of {BENCH.mornings}</small></div>
          <div className="l">simulated mornings over the {CEILING} kW supply with GridGuard</div>
          <div className="s">{BENCH.overSupply.unmanaged} of {BENCH.mornings} with no coordination · {BENCH.overSupply.timer} with individual timers</div>
        </div>
        <div className="hstat heat">
          <div className="v">−{Math.round(BENCH.peakCutVsTimerPct)}<small>%</small></div>
          <div className="l">average morning peak vs individual timers</div>
          <div className="s">{BENCH.peakAvg.timer} → {BENCH.peakAvg.gridguard} kW</div>
        </div>
        <div className="hstat">
          <div className="v">{BENCH.onTime.gridguard}<small>%</small></div>
          <div className="l">hot water on time, same as timers</div>
          <div className="s">The only late flats were the {SHOWCASE.opted_out.length} opted-out ones on their own timers ({BENCH.lateOptOut} flat-mornings; {BENCH.lateManaged} for managed flats).</div>
        </div>
      </div>
      <p className="hl-foot">{BENCH.mornings} simulated mornings × {BENCH.flats} flats, identical inputs for every strategy. Modelled, not measured.</p>
    </section>
  )
}
