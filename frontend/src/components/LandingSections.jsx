import { useEffect, useRef, useState } from 'react'
import { PILOT_EMAIL } from '../config'
import { ASSUMPTIONS, BENCH, SHOWCASE } from '../simdata'
import { AwsIcon } from './icons'

/* Landing sections. Rule: one screen = one idea (big headline, short tagline, one visual).
   Every simulated figure comes from simdata (generated from the model); real-world claims are never made. */

const BUDGET = ASSUMPTIONS.budget_kw
const CEILING = ASSUMPTIONS.ceiling_kw

function Sec({ id, eyebrow, title, tag, children, wide = false }) {
  return (
    <section className={`land-sec ${wide ? 'wide' : ''}`} id={id} aria-labelledby={`${id}-h`}>
      <div className="eyebrow">{eyebrow}</div>
      <h2 id={`${id}-h`} className="land-h">{title}</h2>
      {tag && <p className="land-tag">{tag}</p>}
      {children}
    </section>
  )
}

/* ---------- product screens in device frames (real screenshots of this app) ---------- */
export function ProductSection() {
  return (
    <Sec id="screens" eyebrow="The product" title="One screen for the building. One for every flat."
      tag="The manager sees all 50 geysers against the power budget. Each resident sees only their own plan.">
      <div className="devices">
        <figure className="laptop">
          <a className="lid" href="/shots/control-room.jpg" target="_blank" rel="noreferrer" aria-label="Open the control room screenshot full size">
            <img src="/shots/control-room.jpg" alt="GridGuard control room: the 50-flat building, the live power gauge and demo tools" loading="lazy" /></a>
          <div className="base" aria-hidden="true" />
          <figcaption>Control room · building manager <span className="tap-hint">· tap to enlarge</span></figcaption>
        </figure>
        <figure className="phone">
          <div className="notch" aria-hidden="true" />
          <img src="/shots/resident.jpg" alt="GridGuard resident page: hot water ready by 07:30, geyser on 06:05 to 06:35, plan saved on the geyser" loading="lazy" />
          <figcaption>Resident · one flat</figcaption>
        </figure>
      </div>
    </Sec>
  )
}

/* How it works as a short exchange: resident -> GridGuard (with its slot on a mini timeline) -> geyser.
   Plays once when it scrolls into view; Replay plays it again. Reduced motion: everything shown at once. */
const STEP_MS = 1400

function HowChat() {
  const box = useRef(null)
  const timers = useRef([])
  const [step, setStep] = useState(0)

  const play = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setStep(3); return }
    setStep(0)
    ;[1, 2, 3].forEach((s, i) => timers.current.push(setTimeout(() => setStep(s), 300 + i * STEP_MS)))
  }

  useEffect(() => {
    const el = box.current
    if (!el || !('IntersectionObserver' in window)) { play(); return undefined }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { play(); io.disconnect() } }, { threshold: 0.35 })
    io.observe(el)
    const t = timers.current
    return () => { io.disconnect(); t.forEach(clearTimeout) }
  }, [])

  const cls = (n) => `hc-step${step >= n ? ' on' : ''}`
  const fill = step >= 3 ? 100 : step >= 2 ? 45 : 0
  return (
    <div className="hc" ref={box}>
      <ol className="hc-list">
        <li className={`${cls(1)} hc-right`}>
          <span className="hc-who">1 · Resident</span>
          <p className="hc-msg">I need hot water by <b>7:30</b> on weekdays.</p>
        </li>
        <li className={`${cls(2)} hc-gg`}>
          <span className="hc-who">2 · GridGuard</span>
          <div className="hc-msg">
            <p>Done. Your geyser heats <b>6:45–7:15</b>, so the building stays under its power limit.</p>
            <div className="hc-tl" role="img" aria-label="Timeline from 6:30 to 7:30: heating from 6:45 to 7:15, ready by 7:30">
              <div className="hc-track"><div className="hc-slot"><i style={{ width: `${fill}%` }} /></div><span className="hc-ready" /></div>
              <div className="hc-ticks"><span>6:30</span><span>7:00</span><span className="ok">ready 7:30</span></div>
            </div>
          </div>
        </li>
        <li className={cls(3)}>
          <span className="hc-who">3 · Geyser</span>
          <p className="hc-msg hc-dev"><span className="hc-dot" aria-hidden="true" />Heating now. The plan is saved on the geyser, so it keeps going even if the internet drops.</p>
        </li>
      </ol>
      <div className="hc-foot">
        <span className="hc-dots" aria-hidden="true">{[1, 2, 3].map((n) => <i key={n} className={`${step >= n ? 'done' : ''}${step === n ? ' cur' : ''}`} />)}</span>
        <button type="button" className="hc-replay" onClick={play}>Play again</button>
      </div>
    </div>
  )
}

export function HowSection() {
  return (
    <Sec id="how" eyebrow="How it works" title="Three steps. No booking." tag="Nobody books a slot, nobody is penalised.">
      <HowChat />
    </Sec>
  )
}

/* ---------- the same morning as a load curve (model output, 5-minute max) ---------- */
function PeakStory() {
  const fig = useRef(null)
  const [k, setK] = useState(1)
  useEffect(() => {
    const el = fig.current
    if (!el || !('ResizeObserver' in window)) return undefined
    const ro = new ResizeObserver(([e]) => setK(VW / Math.max(1, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const un = SHOWCASE.curve_unmanaged, gg = SHOWCASE.curve_gridguard
  const N = un.length
  const PADR = 96 * Math.max(1, k * 0.8)   // room for the right-hand labels at 12 px+ on phones
  const x = (i) => PADL + (i / (N - 1)) * (VW - PADL - PADR)
  const y = (kw) => PADT + (1 - Math.min(kw, 100) / 100) * (VH - PADT - PADB)
  const line = (a) => a.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.kw).toFixed(1)}`).join(' ')
  const area = (a) => `${line(a)} L${x(N - 1)},${y(0)} L${x(0)},${y(0)} Z`
  const pi = un.reduce((b, p, i) => (p.kw > un[b].kw ? i : b), 0)
  const ticks = un.map((p, i) => [p.t, i]).filter(([t]) => t.endsWith(':00') || t.endsWith(':30')).filter((_, j) => j % 2 === 0)
  const ggPeak = Math.max(...gg.map((p) => p.kw))
  return (
    <figure className="peak-story" ref={fig} style={{ '--ps-k': k }}
      aria-label={`Simulated morning: without GridGuard the building peaks at ${un[pi].kw} kW, above the ${CEILING} kW supply; GridGuard peaks at ${ggPeak} kW.`}>
      <svg viewBox={`0 0 ${VW} ${VH}`} aria-hidden="true">
        <defs>
          <linearGradient id="ps-gg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffb347" stopOpacity=".55" /><stop offset="1" stopColor="#ff7a1a" stopOpacity="0" /></linearGradient>
          <linearGradient id="ps-un" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff4d5e" stopOpacity=".28" /><stop offset="1" stopColor="#ff4d5e" stopOpacity="0" /></linearGradient>
          <filter id="ps-glow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
        </defs>
        {[0, 25, 50, 75, 100].map((kw) => (
          <g key={kw}><line x1={PADL} x2={VW - PADR} y1={y(kw)} y2={y(kw)} stroke="#1c2530" />
            <text x={PADL - 8} y={y(kw) + 4} textAnchor="end" className="ps-tick">{kw === 100 ? 'kW' : kw}</text></g>
        ))}
        {ticks.map(([t, i]) => <text key={t} x={x(i)} y={VH - 6} textAnchor="middle" className="ps-tick">{t}</text>)}
        <text x={VW - PADR} y={VH - 6} textAnchor="start" className="ps-tick" dx="6">IST</text>
        <line x1={PADL} x2={VW - PADR} y1={y(CEILING)} y2={y(CEILING)} stroke="#ff4d5e" strokeDasharray="3 5" strokeWidth="1.3" />
        <text x={VW - PADR + 8} y={y(CEILING) - 2} className="ps-lab crit">{CEILING} kW supply</text>
        <line x1={PADL} x2={VW - PADR} y1={y(BUDGET)} y2={y(BUDGET)} stroke="#e8f8ff" strokeWidth="1.3" />
        <text x={VW - PADR + 8} y={y(BUDGET) + 14} className="ps-lab cold">{BUDGET} kW budget</text>
        <path d={area(un)} fill="url(#ps-un)" />
        <path className="ps-un" d={line(un)} pathLength="1" fill="none" stroke="#ff6b78" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={x(pi)} cy={y(un[pi].kw)} r="5" fill="#ff4d5e" />
        <circle className="ps-ring" cx={x(pi)} cy={y(un[pi].kw)} r="5" fill="none" stroke="#ff4d5e" strokeWidth="2" />
        <text x={x(pi) + 10} y={y(un[pi].kw) + 4} className="ps-lab crit strong">{un[pi].kw} kW · over the supply</text>
        <path d={area(gg)} fill="url(#ps-gg)" />
        <path d={line(gg)} pathLength="1" fill="none" stroke="#ffad3b" strokeWidth="6" filter="url(#ps-glow)" className="ps-gg-glow" />
        <path className="ps-gg" d={line(gg)} pathLength="1" fill="none" stroke="#ffc46b" strokeWidth="2.4" strokeLinejoin="round" />
      </svg>
      <figcaption>
        <span><i className="sw un" />Without GridGuard</span>
        <span><i className="sw gg" />GridGuard · peak {ggPeak} kW</span>
        <span className="dim">One simulated morning · building load, 5-minute maximum</span>
      </figcaption>
    </figure>
  )
}
const VW = 600, VH = 240, PADL = 38, PADT = 14, PADB = 26

/* 100 dots, one per simulated morning; `over` of them light up red. Spread evenly so no order is implied. */
function Waffle({ over, total, label, warm }) {
  const red = new Set(Array.from({ length: over }, (_, i) => Math.floor((i * total) / Math.max(over, 1))))
  if (over > total - over) {
    // Mostly red: place the few calm dots evenly instead, so they read as scattered.
    red.clear()
    // Step by 37 (coprime with 100) so the calm dots land in different rows and columns.
    const calm = new Set(Array.from({ length: total - over }, (_, i) => (7 + i * 37) % total))
    for (let i = 0; i < total; i++) if (!calm.has(i)) red.add(i)
  }
  return (
    <div className={`waf ${warm ? 'warm' : ''}`}>
      <div className="waf-h">{label}</div>
      <div className="waf-grid" role="img" aria-label={`${over} of ${total} mornings went over the ${CEILING} kW supply ${label.toLowerCase()}`}>
        {Array.from({ length: total }, (_, i) => <span key={i} className={red.has(i) ? 'on' : ''} />)}
      </div>
      <div className="waf-n"><b>{over}</b><span>of {total} mornings over the {CEILING} kW supply</span></div>
    </div>
  )
}

export function ImpactSection({ chart = true }) {
  const b = BENCH
  const chips = (
    <div className="impact">
      <div><div className="k">Average peak · kW</div><div className="vv"><span className="was">{b.peakAvg.unmanaged}</span> → <b>{b.peakAvg.gridguard}</b></div><div className="r">{Math.round(b.peakCutVsUnmanagedPct)} % lower</div></div>
      <div><div className="k">Worst morning · kW</div><div className="vv"><span className="was">{b.peakWorst.unmanaged}</span> → <b>{b.peakWorst.gridguard}</b></div><div className="r">under the {CEILING} kW supply</div></div>
      <div><div className="k">Minutes over the {BUDGET} kW budget</div><div className="vv"><span className="was">{b.overBudgetMin.unmanaged}</span> → <b>{b.overBudgetMin.gridguard}</b></div><div className="r">per morning</div></div>
      <div><div className="k">Energy · kWh</div><div className="vv"><span className="was">{b.kwh.unmanaged}</span> → <b>{b.kwh.gridguard}</b></div><div className="r">same water, same bill</div></div>
    </div>
  )
  if (chart) {
    return (
      <Sec id="impact" eyebrow="Impact · modelled" title="A smaller morning peak. Same hot water."
        tag={`${b.mornings} simulated mornings, same inputs. Before → after: without GridGuard → with GridGuard.`} wide>
        <div className="impact-grid"><PeakStory />{chips}</div>
        <p className="footnote">Simulated, not measured · {CEILING} kW supply, {BUDGET} kW planning budget.</p>
      </Sec>
    )
  }
  return (
    <Sec id="impact" eyebrow="Impact · modelled" title="A smaller morning peak. Same hot water."
      tag={`We ran the same ${b.mornings} mornings twice. Each dot is one morning.`} wide>
      <div className="waf-wrap">
        <div className="waf-pair">
          <Waffle over={b.overSupply.unmanaged} total={b.mornings} label="Without GridGuard" />
          <Waffle over={b.overSupply.gridguard} total={b.mornings} label="With GridGuard" warm />
        </div>
        <div className="waf-side">
          {chips}
          <div className="waf-key"><span><i className="on" />over the supply</span><span><i />within it</span></div>
          <p className="footnote">Simulated, not measured · {CEILING} kW supply, {BUDGET} kW planning budget.</p>
        </div>
      </div>
    </Sec>
  )
}

/* Line icons for the safety rules (our own drawings, stroke = currentColor). */
const SAFE_IC = {
  offline: 'M2 8.5a15 15 0 0 1 4.5-2.8M10 5.2A15 15 0 0 1 22 8.5M5 12a10 10 0 0 1 3-1.8M14 10.4a10 10 0 0 1 5 1.6M8.5 15.5a5 5 0 0 1 6 0M12 19h.01M3 3l18 18',
  limit: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  choice: 'M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7zM16 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  privacy: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2',
  alert: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 0 0 4 0',
  ai: 'M12 3v4M12 17v4M3 12h4M17 12h4M7.5 7.5l2 2M14.5 14.5l2 2M16.5 7.5l-2 2M9.5 14.5l-2 2',
}

const SAFE = [
  ['offline', 'Works offline', 'Internet down? Each geyser follows its saved plan, within a safe local limit.'],
  ['limit', 'Heat now, within limits', 'A resident can jump the queue, but never past the building budget.'],
  ['choice', 'Your choice', 'One switch hands the geyser back to its own timer.'],
  ['privacy', 'Your data stays private', 'Residents see only their own flat. Passwords are held by Amazon Cognito.'],
  ['alert', 'Alerts, not switch-offs', 'A physics check flags a stuck thermostat. GridGuard never turns a geyser off by itself.'],
  ['ai', 'AI never controls geysers', 'The manager summary only repeats numbers that were already checked.'],
]

export function SafetySection() {
  return (
    <Sec id="safety" eyebrow="Safety" title="Built so a bad moment stays small." tag="Six rules GridGuard always keeps.">
      <div className="safe">{SAFE.map(([k, t, d]) => (
        <div key={k} className="safe-item">
          <span className="safe-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={SAFE_IC[k]} /></svg></span>
          <div><h3>{t}</h3><p>{d}</p></div>
        </div>
      ))}</div>
    </Sec>
  )
}

/* ---------- AWS services actually used by this deployment (infra/template.yaml) ---------- */
export const AWS_USED = [
  ['iot', 'AWS IoT Core', 'geyser messages in and plans out'],
  ['lambda', 'AWS Lambda', 'ingest, scheduler, API, onboarding'],
  ['db', 'Amazon DynamoDB', 'devices, readings, plans, alerts'],
  ['clock', 'Amazon EventBridge', 're-plan every 5 minutes'],
  ['api', 'Amazon API Gateway', 'secure HTTP API'],
  ['key', 'Amazon Cognito', 'sign-in, admin and resident roles'],
  ['web', 'AWS Amplify', 'hosts this site'],
  ['chart', 'Amazon CloudWatch', 'logs and alert trail'],
  ['stack', 'AWS SAM', 'the whole stack as code'],
]

export function BuiltOnAws({ compact = false }) {
  return (
    <div className={`aws-strip ${compact ? 'compact' : ''}`} aria-label="Built on AWS">
      <div className="eyebrow">Built on AWS · running in us-east-1 · <a href="/architecture.svg" target="_blank" rel="noreferrer">see the architecture</a></div>
      <ul>
        {AWS_USED.map(([k, n, d]) => (
          <li key={n} title={d}><AwsIcon k={k} /><span><b>{n}</b>{!compact && <em>{d}</em>}</span></li>
        ))}
      </ul>
    </div>
  )
}

/* ---------- For buildings: pilot-ready (future scope, said honestly) ---------- */
const ONBOARD = [
  ['Building meter', 'reads the total load of the building, so GridGuard knows the real headroom.'],
  ['Smart plug or relay on each geyser', 'switches the geyser on and off (a meter only measures; something has to switch).'],
  ['Residents sign up', 'each resident signs up from their phone and lands straight in their own flat.'],
  ['Set the limits', 'the admin enters the supply ceiling and the planning budget.'],
  ['Go live', 'with fail-safe: every geyser keeps a cached plan if the link drops.'],
]
// The pilot button shows only once a real address is configured (VITE_PILOT_EMAIL), never the placeholder.
const HAS_PILOT_EMAIL = Boolean(PILOT_EMAIL) && !PILOT_EMAIL.endsWith('.example')
const ROADMAP = ['Smart-meter ingestion', 'Real plug and relay integrations', 'Multi-building dashboard', 'Tariff-aware scheduling', 'Mobile app']

export function BuildingsSection() {
  const subject = encodeURIComponent('GridGuard pilot')
  return (
    <Sec id="buildings" eyebrow="For buildings" title="Built for real buildings. Pilot-ready."
      tag="Today's demo runs on a simulated 50-flat building with virtual geysers. This is what a real pilot needs.">
      <details className="onboard-fold">
        <summary>What a real pilot needs · 5 steps</summary>
        <ol className="onboard">
          {ONBOARD.map(([t, d], i) => <li key={t}><span className="n">{i + 1}</span><div><h3>{t}</h3><p>{d}</p></div></li>)}
        </ol>
      </details>
      <div className="roadmap">
        <div className="eyebrow">Roadmap</div>
        <ul>{ROADMAP.map((r) => <li key={r}>{r}<span className="planned">Planned</span></li>)}</ul>
      </div>
      {HAS_PILOT_EMAIL && <a className="btn primary lg" href={`mailto:${PILOT_EMAIL}?subject=${subject}`}>Talk to us about a pilot</a>}
    </Sec>
  )
}

const FAQ = [
  ['Will residents have to change their routine?', 'No. They say when they need hot water; GridGuard picks when to heat.'],
  ['Does it cut the electricity bill?', `Not by much, and we say so: the same water is heated (${BENCH.kwh.timer} → ${BENCH.kwh.gridguard} kWh per simulated morning). The gain is the peak your supply has to carry.`],
  ['What happens when everyone needs water at once?', 'Deadlines go first. If a few flats cannot be ready on time, they see the earliest time, and delays rotate so the same flat is not always last.'],
  ['What if a resident needs hot water right now?', '"Heat now" puts them first in line, as long as the building has spare power.'],
  ['Is this running in a real building?', `Not yet. The demo is a simulated building of 50 geysers running on AWS, and every result is modelled (${BENCH.mornings} simulated mornings), not measured.`],
]

export function FaqSection() {
  return (
    <Sec id="faq" eyebrow="Questions" title="Frequently asked.">
      <div className="faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
    </Sec>
  )
}

export function Footer() {
  return (
    <footer className="land-foot">
      <div><b>GridGuard</b> · hot water on time, power within budget</div>
      <nav aria-label="Footer"><a href="#screens">Product</a><a href="#how">How it works</a><a href="#buildings">For buildings</a><a href="#safety">Safety</a><a href="https://github.com/shanvii18/gridguard" target="_blank" rel="noreferrer">GitHub</a></nav>
      <div className="dim">Team Alpha · AWS Winter Hacks 2026 · Simulated building of 50 flats; all results are modelled, not measured.</div>
    </footer>
  )
}
