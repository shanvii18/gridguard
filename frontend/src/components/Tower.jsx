import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtTime } from '../time'

/**
 * The building IS the gauge (playbook #05 digital twin + #03 load balancing):
 * 10 floors × 5 flats. Each window is a flat's geyser, coloured by what it is doing:
 * one warm ramp from black to orange, solid colours only: bright orange = heating now, cream = hot water ready,
 * dark amber + orange underline = heats in the next slot, brown = delayed (building full, ETA),
 * red-orange (fast pulse) = manual override, red + ring = suspected fault, black = idle.
 * Behind the facade a warm haze rises to the building's current load (0 kW at the ground, 80 kW at the roof),
 * and the 68 kW planning budget is the glowing ceiling line across the facade.
 */
const W = 470, H = 610
const X0 = 78, X1 = 342                    // facade
const GROUND = 566, TOP = 106              // 0 kW … SCALE_KW
const SCALE_KW = 80
const FLOORS = 10, PER = 5
const FLOOR_H = (GROUND - TOP) / FLOORS
const WIN_W = 38, WIN_H = 26
const GAP = (X1 - X0 - 2 * 16 - PER * WIN_W) / (PER - 1)

export const LABEL = { heating: 'Heating now', ready: 'Hot water ready', queued: 'Heats in the next slot',
  delayed: 'Delayed · building full', paused: 'Paused for building load', idle: 'Idle',
  override: 'Manual override', alert: 'Suspected fault', no_data: 'No recent data', opt_out: 'Opted out · own timer',
  away: 'Away (vacation mode)' }

// One colour per job (text never wears these; labels stay in text inks).
export const TONE = { heating: '#ff9a2e', ready: '#ffe2a8', queued: '#ff8a1f', delayed: '#a8641e',
  override: '#ff5a1f', alert: '#ff2d3d', paused: '#6b4a2a' }

/** The single source for every count on the control room (tiles, legend, building label). */
export function twinCounts(twin) {
  const n = {}
  ;(twin || []).forEach((t) => { const c = cls(t); n[c] = (n[c] || 0) + 1 })
  return n
}
const lit = (t, c) => c === 'opt_out' && t.kw > 0   // an opted-out geyser heating on its own timer

const kwY = (kw) => GROUND - (Math.min(kw, SCALE_KW) / SCALE_KW) * (GROUND - TOP)

function cellXY(i) {
  const floor = Math.floor(i / PER)     // F01–F05 on floor 1 (bottom)
  const col = i % PER
  return { x: X0 + 16 + col * (WIN_W + GAP), y: GROUND - (floor + 1) * FLOOR_H + (FLOOR_H - WIN_H) / 2, floor: floor + 1 }
}

export function cls(t) {
  const p = t.plan || {}
  if (t.alert) return 'alert'
  if (t.mode === 'opt_out') return 'opt_out'          // own timer; the window still glows while it draws power
  if (t.state === 'override') return 'override'
  if (t.state === 'heating') return 'heating'
  if (t.state === 'paused') return 'paused'
  if (t.away) return 'away'
  if (p.eta) return 'delayed'
  if (t.state === 'queued' || p.next) return 'queued'
  if (p.ready) return 'ready'
  return t.state === 'idle' ? 'idle' : 'no_data'
}

const FILL = {
  heating: 'url(#tw-heat)', override: 'url(#tw-override)', ready: 'url(#tw-ready)', queued: '#4a2a0c',
  delayed: '#2a1a0b', paused: '#1f160e', idle: '#101317', no_data: '#08090b', opt_out: '#17181b', away: '#060708',
  alert: 'url(#tw-alert)',
}
const STROKE = { heating: '#ffc061', ready: '#fff1d0', queued: '#8a4d14', delayed: '#6e4216', paused: '#4a3420',
  override: '#ffb08a', no_data: '#14171b', alert: '#ff8a8f', idle: '#1c2026', opt_out: '#24262a', away: '#3a2a1a' }
const GLOW = { heating: [.65, 6], override: [.85, 9], alert: [.9, 10], ready: [.35, 4] }   // [opacity, spread]

export default function Tower({ twin, totalKw, budgetKw = 68, ceilingKw = 72, ambient = false, selected, onSelect, compact = false,
  pumpKw = null, offline = false, sweepKey = 0, flash = [] }) {
  const [tip, setTip] = useState(null)
  const wrap = useRef(null)
  const [amb, setAmb] = useState(() => ambientTwin(0))

  useEffect(() => {
    if (!ambient) return undefined
    let k = 0
    const id = setInterval(() => setAmb(ambientTwin(++k)), 1400)
    return () => clearInterval(id)
  }, [ambient])

  const flats = useMemo(() => (ambient ? amb : twin || []), [ambient, amb, twin])
  const load = ambient ? 30 + flats.filter((f) => f.state === 'heating').length * 2 : totalKw
  const counts = twinCounts(flats)
  const summary = useMemo(() => {
    const c = {}
    flats.forEach((f) => { const k = cls(f); c[k] = (c[k] || 0) + 1 })
    return Object.entries(c).map(([k, n]) => `${n} ${LABEL[k] || k}`).join(', ')
  }, [flats])

  function show(e, f) {
    if (ambient) return
    const r = wrap.current.getBoundingClientRect()
    const b = e.currentTarget.getBoundingClientRect()
    setTip({ f, x: b.left + b.width / 2 - r.left, y: b.top - r.top })
  }

  const yBudget = kwY(budgetKw), yCeil = kwY(ceilingKw)
  const yLoad = load != null ? kwY(load) : null
  const over = load != null && load > budgetKw

  return (
    <div className="tower-wrap" ref={wrap}>
      <svg className="tower" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={ambient ? 'Illustration: a 10-floor apartment building whose windows glow as geysers heat.' :
          `Digital twin of 50 flats. ${summary}.${load != null ? ` Building load ${load} kW against a ${budgetKw} kW budget.` : ''}`}>
        <defs>
          <radialGradient id="tw-heat" cx="50%" cy="55%" r="75%">
            <stop offset="0" stopColor="#fff1c9" /><stop offset=".35" stopColor="#ffc35c" /><stop offset=".8" stopColor="#ff8a1f" /><stop offset="1" stopColor="#e0631a" />
          </radialGradient>
          <radialGradient id="tw-override" cx="50%" cy="50%" r="75%"><stop offset="0" stopColor="#ffd0b0" /><stop offset=".45" stopColor="#ff6a2a" /><stop offset="1" stopColor="#c23a0c" /></radialGradient>
          <radialGradient id="tw-ready" cx="50%" cy="55%" r="80%"><stop offset="0" stopColor="#fffaf0" /><stop offset=".6" stopColor="#ffe9bf" /><stop offset="1" stopColor="#f2c77e" /></radialGradient>
          <linearGradient id="tw-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#18212c" /><stop offset=".5" stopColor="#111821" /><stop offset="1" stopColor="#0d131a" /></linearGradient>
          <linearGradient id="tw-alert" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff8a95" /><stop offset="1" stopColor="#d61f33" /></linearGradient>
          <linearGradient id="tw-haze" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={over ? '#e5484d' : '#ff9a2e'} stopOpacity=".38" /><stop offset=".25" stopColor={over ? '#e5484d' : '#ff8a1f'} stopOpacity=".14" /><stop offset="1" stopColor="#ff8a1f" stopOpacity=".03" />
          </linearGradient>
          <linearGradient id="tw-body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#0f151d" /><stop offset=".5" stopColor="#121a24" /><stop offset="1" stopColor="#0c1118" /></linearGradient>
          <filter id="tw-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="7" /></filter>
          <filter id="tw-line" x="-10%" y="-400%" width="120%" height="900%"><feGaussianBlur stdDeviation="3" /></filter>
          <linearGradient id="tw-sweep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8fc3ea" stopOpacity="0" /><stop offset=".85" stopColor="#8fc3ea" stopOpacity=".35" /><stop offset="1" stopColor="#eef0f3" stopOpacity=".9" /></linearGradient>
          <clipPath id="tw-facade"><rect x={X0} y={TOP} width={X1 - X0} height={GROUND - TOP} /></clipPath>
        </defs>

        {/* roof furniture */}
        <line x1={X0 + 40} y1={TOP - 52} x2={X0 + 40} y2={TOP} stroke="#33383f" strokeWidth="2" />
        <circle cx={X0 + 40} cy={TOP - 54} r="3" fill="#e5484d"><animate attributeName="opacity" values="1;.2;1" dur="2.4s" repeatCount="indefinite" /></circle>
        <rect x={X1 - 86} y={TOP - 34} width="50" height="26" rx="4" fill="#121a24" stroke="#33383f" />
        <line x1={X1 - 80} y1={TOP - 8} x2={X1 - 80} y2={TOP} stroke="#33383f" strokeWidth="2" />
        <line x1={X1 - 42} y1={TOP - 8} x2={X1 - 42} y2={TOP} stroke="#33383f" strokeWidth="2" />
        <text x={X1 - 61} y={TOP - 17} textAnchor="middle" fontSize="8" fill="#8b939e" fontFamily="var(--mono)">H₂O</text>

        {/* body */}
        <rect x={X0 - 6} y={TOP - 8} width={X1 - X0 + 12} height="10" rx="2" fill="#1f2329" />
        <rect x={X0} y={TOP} width={X1 - X0} height={GROUND - TOP} fill="url(#tw-body)" stroke="#262a31" />

        {/* load haze rising behind the windows */}
        {yLoad != null && (
          <g clipPath="url(#tw-facade)">
            <rect x={X0} y={yLoad} width={X1 - X0} height={GROUND - yLoad} fill="url(#tw-haze)">
              <animate attributeName="opacity" values=".85;1;.85" dur="4s" repeatCount="indefinite" />
            </rect>
            <line x1={X0} x2={X1} y1={yLoad} y2={yLoad} stroke={over ? '#e5484d' : '#e8a33d'} strokeOpacity=".7" strokeWidth="1" />
          </g>
        )}

        {/* floor slabs + numbers */}
        {Array.from({ length: FLOORS }, (_, f) => {
          const y = GROUND - f * FLOOR_H
          return (
            <g key={f}>
              <line x1={X0} x2={X1} y1={y} y2={y} stroke="#18202a" />
              {!compact && <text x={X0 - 12} y={y - FLOOR_H / 2 + 4} textAnchor="end" fontSize="10" fill="#8b939e" fontFamily="var(--mono)">{String(f + 1).padStart(2, '0')}</text>}
            </g>
          )
        })}

        {/* glow layer (behind windows) */}
        <g filter="url(#tw-glow)">
          {flats.map((t, i) => {
            const c = lit(t, cls(t)) ? 'override' : cls(t)
            if (!GLOW[c]) return null
            const [op, sp] = GLOW[c]
            const { x, y } = cellXY(i)
            return <rect key={t.flat_id} className={`halo ${c}`} x={x - sp} y={y - sp} width={WIN_W + 2 * sp} height={WIN_H + 2 * sp} rx="7"
              fill={TONE[c]} opacity={op} style={{ animationDelay: `${(i * 0.29) % 2}s` }} />
          })}
        </g>

        {/* windows */}
        {flats.map((t, i) => {
          const c0 = cls(t)
          const c = lit(t, c0) ? 'override' : c0   // same look as an override (uncontrolled load), counted as opted out
          const { x, y, floor } = cellXY(i)
          return (
            <rect key={t.flat_id} className={`win ${c} ${selected === t.flat_id ? 'sel' : ''} ${flash.includes(t.flat_id) ? 'flash' : ''}`}
              x={x} y={y} width={WIN_W} height={WIN_H} rx="3"
              fill={FILL[c] || FILL.idle} stroke={STROKE[c] || '#1c2026'} strokeWidth={c === 'override' ? 1.4 : 1}

              style={{ animationDelay: `${(i * 0.37) % 3}s` }}
              tabIndex={ambient ? -1 : 0}
              aria-label={ambient ? undefined : `${t.flat_id}, floor ${floor}: ${t.alert ? 'suspected fault, ' : ''}${LABEL[c0] || c0}, ${t.kw} kW`}
              onMouseEnter={(e) => show(e, t)} onFocus={(e) => show(e, t)}
              onMouseLeave={() => setTip(null)} onBlur={() => setTip(null)}
              onClick={() => onSelect?.(t.flat_id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(t.flat_id) } }} />
          )
        })}
        {/* window details (no pointer events): heat fill rising with the cycle, blue "next slot" line,
             */}
        <g pointerEvents="none">
          {flats.map((t, i) => {
            const c = cls(t)
            const { x, y } = cellXY(i)
            if (c === 'queued') return (
              <g key={`d${t.flat_id}`}>
                <line x1={x + 3} x2={x + WIN_W - 3} y1={y + WIN_H - 4} y2={y + WIN_H - 4} stroke="#ff8a1f" strokeWidth="5" strokeLinecap="round" opacity=".45" filter="url(#tw-line)" />
                <line className="tw-next" x1={x + 3} x2={x + WIN_W - 3} y1={y + WIN_H - 4} y2={y + WIN_H - 4} stroke="#ffad4d" strokeWidth="2.5" strokeLinecap="round"
                  style={{ animationDelay: `${(i * 0.23) % 1.2}s` }} />
              </g>
            )
            return null
          })}
        </g>

        {/* window mullions for idle glass */}
        {flats.map((t, i) => {
          if (!['idle', 'no_data', 'opt_out', 'away'].includes(cls(t))) return null
          const { x, y } = cellXY(i)
          return <line key={`m${t.flat_id}`} x1={x + WIN_W / 2} x2={x + WIN_W / 2} y1={y + 2} y2={y + WIN_H - 2} stroke="#000" strokeOpacity=".25" pointerEvents="none" />
        })}

        {/* budget ceiling (glowing) + hard ceiling */}
        <g pointerEvents="none">
          <line x1={X0 - 4} x2={X1 + 18} y1={yCeil} y2={yCeil} stroke="#e5484d" strokeWidth="1.2" strokeDasharray="2 4" />
          <line x1={X0 - 4} x2={X1 + 18} y1={yBudget} y2={yBudget} stroke="#8fc3ea" strokeWidth="4" filter="url(#tw-line)" opacity=".9">
            <animate attributeName="opacity" values=".55;1;.55" dur="3s" repeatCount="indefinite" />
          </line>
          <line x1={X0 - 4} x2={X1 + 18} y1={yBudget} y2={yBudget} stroke="#eef0f3" strokeWidth="1.4" />
          {!compact && <text x={X1 + 24} y={yCeil + 3} fontSize="10" fill="#ff8a95" fontFamily="var(--mono)">{ceilingKw} kW ceiling</text>}
          {!compact && <text x={X1 + 24} y={yBudget + 4} fontSize="11" fill="#dfe3e8" fontFamily="var(--mono)" fontWeight="500">{budgetKw} kW budget</text>}
          {/* the number itself lives in the power gauge (one place for "right now"); the haze shows the level */}
        </g>

        {/* fault rings: a pulsing red ring around every flat with an open alert */}
        {!ambient && flats.map((t, i) => {
          if (!t.alert) return null
          const { x, y } = cellXY(i)
          return (
            <g key={`ring${t.flat_id}`} pointerEvents="none">
              <rect className="tw-ring" x={x - 6} y={y - 6} width={WIN_W + 12} height={WIN_H + 12} rx="8" fill="none" stroke="#e5484d" strokeWidth="2" />
              <text x={x + WIN_W / 2} y={y - 9} textAnchor="middle" fontSize="9" fill="#ff8a95" fontFamily="var(--mono)">⚠ {t.flat_id}</text>
            </g>
          )
        })}

        {/* replan sweep: a cool scan line runs down the facade whenever the scheduler issues new plans */}
        {!ambient && sweepKey > 0 && (
          <g key={`sweep${sweepKey}`} clipPath="url(#tw-facade)" pointerEvents="none">
            <rect className="tw-sweep" x={X0} y={TOP - 40} width={X1 - X0} height="40" fill="url(#tw-sweep)" />
          </g>
        )}

        {/* cloud offline veil */}
        {!ambient && offline && (
          <g pointerEvents="none">
            <rect x={X0} y={TOP} width={X1 - X0} height={GROUND - TOP} fill="#05070a" opacity=".55" />
            <rect x={(X0 + X1) / 2 - 104} y={(TOP + GROUND) / 2 - 26} width="208" height="52" rx="8" fill="#0d1218" stroke="#4f86b8" />
            <text x={(X0 + X1) / 2} y={(TOP + GROUND) / 2 - 5} textAnchor="middle" fontSize="12" fill="#cfe6ff" fontFamily="var(--mono)" letterSpacing="1">CLOUD OFFLINE</text>
            <text x={(X0 + X1) / 2} y={(TOP + GROUND) / 2 + 13} textAnchor="middle" fontSize="10" fill="#8fa3b8" fontFamily="var(--mono)">running cached plans</text>
          </g>
        )}

        {/* pump house (right of the building, at ground level) */}
        {!ambient && pumpKw != null && (
          <g className={`tw-pump ${pumpKw > 0 ? 'on' : ''}`} pointerEvents="none">
            <rect x={X1 + 22} y={GROUND - 42} width="78" height="42" rx="4" fill="#0f151d" stroke={pumpKw > 0 ? '#2ec4b6' : '#33383f'} />
            <g transform={`translate(${X1 + 42} ${GROUND - 21})`}>
              <circle r="12" fill="none" stroke={pumpKw > 0 ? '#2ec4b6' : '#454b54'} strokeWidth="1.5" />
              <g className="tw-fan"><path d="M0 -9 L3 0 L0 9 L-3 0 Z M-9 0 L0 -3 L9 0 L0 3 Z" fill={pumpKw > 0 ? '#2ec4b6' : '#454b54'} /></g>
            </g>
            <text x={X1 + 60} y={GROUND - 24} fontSize="9" fill={pumpKw > 0 ? '#7fe3d8' : '#8b939e'} fontFamily="var(--mono)">PUMP</text>
            <text x={X1 + 60} y={GROUND - 11} fontSize="10" fill={pumpKw > 0 ? '#c8fff8' : '#8b939e'} fontFamily="var(--mono)" fontWeight="600">{pumpKw > 0 ? `${pumpKw} kW` : 'OFF'}</text>
          </g>
        )}

        {/* ground */}
        <line x1="24" x2={X1 + 60} y1={GROUND + 1} y2={GROUND + 1} stroke="#33383f" />
        {!compact && ambient && <text x={(X0 + X1) / 2} y={GROUND + 22} textAnchor="middle" fontSize="12" fill="#a3abb5" fontFamily="var(--sans)">
          {ambient ? 'GridGuard · 50 flats' : <>
            <tspan fill="#e8a33d" fontWeight="600">{counts.heating || 0} heating</tspan> · <tspan fill="#5aa9e6" fontWeight="600">{counts.ready || 0} ready</tspan> · 50 flats
          </>}
        </text>}
      </svg>
      {tip && (
        <div className="tower-tip" style={{ left: tip.x, top: tip.y }}>
          <div><b>{tip.f.flat_id}</b> · floor {cellXY(flats.indexOf(tip.f)).floor}{tip.f.alert && <span style={{ color: '#ff8a95' }}> · ⚠ suspected fault</span>}</div>
          <div className="muted"><i className="tip-dot" style={{ background: TONE[cls(tip.f)] || '#454b54' }} />{LABEL[cls(tip.f)] || tip.f.state} · <b>{tip.f.kw}</b> kW</div>
          {tip.f.plan?.next && <div className="tiny" style={{ color: '#ffad4d' }}>next heat-up {fmtTime(tip.f.plan.next)} IST</div>}
          {tip.f.plan?.eta && <div className="tiny" style={{ color: '#e0a060' }}>earliest ready {fmtTime(tip.f.plan.eta)} IST</div>}
          <div className="dim tiny">{tip.f.tank_l} L · {tip.f.rated_kw} kW{tip.f.last_seen ? ` · seen ${fmtTime(tip.f.last_seen)} IST` : ''}</div>
        </div>
      )}
    </div>
  )
}

export function TowerLegend({ twin }) {
  const n = twinCounts(twin)
  const items = [
    ['heating', 'radial-gradient(#fff1c9,#ffb347 45%,#e0631a)', '#ffc061'],
    ['ready', 'radial-gradient(#fffaf0,#ffe9bf 60%,#f2c77e)', '#fff1d0'],
    ['queued', 'linear-gradient(#4a2a0c 0 65%,#ffad4d 65% 85%,#4a2a0c 85%)', '#8a4d14'],
    ['delayed', '#2a1a0b', '#6e4216'],
    ['override', 'radial-gradient(#ffd0b0,#ff6a2a 50%,#c23a0c)', '#ffb08a'],
    ['alert', 'linear-gradient(#ff8a95,#d61f33)', '#ff8a8f'],
    ['paused', '#1f160e', '#4a3420'],
    ['idle', '#101317', '#1c2026'],
    ['opt_out', '#17181b', '#24262a'],
    ['away', '#060708', '#3a2a1a'],
  ]
  const short = { heating: 'Heating now', ready: 'Hot water ready', queued: 'Next slot', delayed: 'Delayed (ETA)',
    override: 'Manual override', alert: 'Suspected fault', paused: 'Paused', idle: 'Idle', opt_out: 'Opted out',
    away: 'Away' }
  // Fewer states: the four key ones always, the rest only when a flat is actually in that state.
  const KEY = ['heating', 'ready', 'queued', 'alert']
  const shown = twin ? items.filter(([k]) => KEY.includes(k) || n[k]) : items
  return (
    <div className="tower-legend">
      {shown.map(([k, bg, border]) => (
        <span key={k} className={`lg ${k} ${twin && !n[k] ? 'zero' : ''}`}>
          <i style={{ background: bg, borderColor: border, boxShadow: ['heating', 'ready', 'override', 'alert'].includes(k) ? `0 0 8px ${TONE[k]}88` : 'none' }} />
          {short[k]}{twin ? <b>{n[k] || 0}</b> : null}
        </span>
      ))}
    </div>
  )
}

// Ambient building for the sign-in screen: a deterministic "morning" of windows lighting up and going out.
function ambientTwin(k) {
  return Array.from({ length: 50 }, (_, i) => {
    const phase = Math.sin(i * 12.9898 + k * 0.35) * 43758.5453
    const r = phase - Math.floor(phase)
    const state = r > 0.68 ? 'heating' : r > 0.56 ? 'queued' : 'idle'
    const plan = { next: null, ready: state === 'idle' && r > 0.3, eta: null }
    return { flat_id: `F${String(i + 1).padStart(2, '0')}`, state, kw: state === 'heating' ? 2 : 0, mode: 'managed', plan,
      energy_kwh: +(r * 1.0).toFixed(2), threshold_kwh: 1.22 }
  })
}
