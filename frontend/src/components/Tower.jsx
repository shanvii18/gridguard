import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtTime } from '../time'

/**
 * The building IS the gauge (playbook #05 digital twin + #03 load balancing):
 * 10 floors × 5 flats. Each window is a flat's geyser, coloured by what it is doing:
 * orange = heating now (fill rises with the cycle), green = hot water ready, blue line = heats in the next slot,
 * gold dashed = delayed (building full, has an ETA), magenta = manual override, red = suspected fault.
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
  override: 'Manual override', alert: 'Suspected fault', no_data: 'No recent data', opt_out: 'Opted out (own timer)' }

// One colour per job (text never wears these; labels stay in text inks).
export const TONE = { heating: '#ff9a2e', ready: '#3ddc84', queued: '#4da3ff', delayed: '#ffc83d',
  override: '#ff3ea5', alert: '#ff3b4f', paused: '#7e9bb8' }

const kwY = (kw) => GROUND - (Math.min(kw, SCALE_KW) / SCALE_KW) * (GROUND - TOP)

function cellXY(i) {
  const floor = Math.floor(i / PER)     // F01–F05 on floor 1 (bottom)
  const col = i % PER
  return { x: X0 + 16 + col * (WIN_W + GAP), y: GROUND - (floor + 1) * FLOOR_H + (FLOOR_H - WIN_H) / 2, floor: floor + 1 }
}

export function cls(t) {
  const p = t.plan || {}
  if (t.alert) return 'alert'
  if (t.state === 'override' || (t.mode === 'opt_out' && t.state === 'heating')) return 'override'
  if (t.state === 'heating') return 'heating'
  if (t.state === 'paused') return 'paused'
  if (p.eta) return 'delayed'
  if (t.state === 'queued' || p.next) return 'queued'
  if (p.ready) return 'ready'
  if (t.mode === 'opt_out') return 'opt_out'
  return t.state === 'idle' ? 'idle' : 'no_data'
}

const FILL = {
  heating: 'url(#tw-heat-bg)', override: 'url(#tw-override)', ready: 'url(#tw-ready)', queued: 'url(#tw-glass)',
  delayed: 'url(#tw-delayed)', paused: '#15202c', idle: 'url(#tw-glass)', no_data: '#0a0d12', opt_out: 'url(#tw-hatch)',
  alert: 'url(#tw-alert)',
}
const STROKE = { heating: '#ffb45c', ready: '#3ddc84', queued: '#2b4766', delayed: '#ffc83d', paused: '#7e9bb8',
  override: '#ff8fcf', no_data: '#1e2834', alert: '#ff6b78' }
const GLOW = { heating: [.6, 6], override: [.85, 9], alert: [.9, 10], ready: [.42, 4] }   // [opacity, spread]
// Share of a normal heating cycle done: D1 threshold = 1.3 × modelled energy, so modelled = threshold / 1.3.
const cycleShare = (t) => (t.threshold_kwh ? Math.max(.08, Math.min(1, (t.energy_kwh || 0) / (t.threshold_kwh / 1.3))) : .5)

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

  const flats = ambient ? amb : twin || []
  const load = ambient ? 30 + flats.filter((f) => f.state === 'heating').length * 2 : totalKw
  const heating = flats.filter((f) => f.kw > 0).length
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
          <linearGradient id="tw-heat-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3a1d08" /><stop offset="1" stopColor="#5a2a0a" /></linearGradient>
          <linearGradient id="tw-fill" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff7a12" /><stop offset=".7" stopColor="#ffb347" /><stop offset="1" stopColor="#fff1c9" /></linearGradient>
          <radialGradient id="tw-override" cx="50%" cy="50%" r="75%"><stop offset="0" stopColor="#ffd6ee" /><stop offset=".45" stopColor="#ff5cb8" /><stop offset="1" stopColor="#c2187a" /></radialGradient>
          <radialGradient id="tw-ready" cx="50%" cy="55%" r="80%"><stop offset="0" stopColor="#c9ffe0" /><stop offset=".5" stopColor="#3ddc84" /><stop offset="1" stopColor="#14834a" /></radialGradient>
          <pattern id="tw-delayed" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#231c08" /><line x1="0" y1="0" x2="0" y2="8" stroke="#5a4712" strokeWidth="3" />
          </pattern>
          <linearGradient id="tw-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#18212c" /><stop offset=".5" stopColor="#111821" /><stop offset="1" stopColor="#0d131a" /></linearGradient>
          <linearGradient id="tw-alert" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff8a95" /><stop offset="1" stopColor="#d61f33" /></linearGradient>
          <pattern id="tw-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="#10161e" /><line x1="0" y1="0" x2="0" y2="6" stroke="#2a3646" strokeWidth="2" />
          </pattern>
          <linearGradient id="tw-haze" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={over ? '#ff4d5e' : '#ff9a2e'} stopOpacity=".38" /><stop offset=".25" stopColor={over ? '#ff4d5e' : '#ff8a1f'} stopOpacity=".14" /><stop offset="1" stopColor="#ff8a1f" stopOpacity=".03" />
          </linearGradient>
          <linearGradient id="tw-body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#0f151d" /><stop offset=".5" stopColor="#121a24" /><stop offset="1" stopColor="#0c1118" /></linearGradient>
          <filter id="tw-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="7" /></filter>
          <filter id="tw-line" x="-10%" y="-400%" width="120%" height="900%"><feGaussianBlur stdDeviation="3" /></filter>
          <linearGradient id="tw-sweep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9fe0ff" stopOpacity="0" /><stop offset=".85" stopColor="#9fe0ff" stopOpacity=".35" /><stop offset="1" stopColor="#e8f8ff" stopOpacity=".9" /></linearGradient>
          <clipPath id="tw-facade"><rect x={X0} y={TOP} width={X1 - X0} height={GROUND - TOP} /></clipPath>
        </defs>

        {/* roof furniture */}
        <line x1={X0 + 40} y1={TOP - 52} x2={X0 + 40} y2={TOP} stroke="#2a3646" strokeWidth="2" />
        <circle cx={X0 + 40} cy={TOP - 54} r="3" fill="#ff4d5e"><animate attributeName="opacity" values="1;.2;1" dur="2.4s" repeatCount="indefinite" /></circle>
        <rect x={X1 - 86} y={TOP - 34} width="50" height="26" rx="4" fill="#121a24" stroke="#2a3646" />
        <line x1={X1 - 80} y1={TOP - 8} x2={X1 - 80} y2={TOP} stroke="#2a3646" strokeWidth="2" />
        <line x1={X1 - 42} y1={TOP - 8} x2={X1 - 42} y2={TOP} stroke="#2a3646" strokeWidth="2" />
        <text x={X1 - 61} y={TOP - 17} textAnchor="middle" fontSize="8" fill="#6c7a8c" fontFamily="var(--mono)">H₂O</text>

        {/* body */}
        <rect x={X0 - 6} y={TOP - 8} width={X1 - X0 + 12} height="10" rx="2" fill="#1a2330" />
        <rect x={X0} y={TOP} width={X1 - X0} height={GROUND - TOP} fill="url(#tw-body)" stroke="#1e2834" />

        {/* load haze rising behind the windows */}
        {yLoad != null && (
          <g clipPath="url(#tw-facade)">
            <rect x={X0} y={yLoad} width={X1 - X0} height={GROUND - yLoad} fill="url(#tw-haze)">
              <animate attributeName="opacity" values=".85;1;.85" dur="4s" repeatCount="indefinite" />
            </rect>
            <line x1={X0} x2={X1} y1={yLoad} y2={yLoad} stroke={over ? '#ff4d5e' : '#ffad3b'} strokeOpacity=".7" strokeWidth="1" />
          </g>
        )}

        {/* floor slabs + numbers */}
        {Array.from({ length: FLOORS }, (_, f) => {
          const y = GROUND - f * FLOOR_H
          return (
            <g key={f}>
              <line x1={X0} x2={X1} y1={y} y2={y} stroke="#18202a" />
              {!compact && <text x={X0 - 12} y={y - FLOOR_H / 2 + 4} textAnchor="end" fontSize="10" fill="#4d5b6d" fontFamily="var(--mono)">{String(f + 1).padStart(2, '0')}</text>}
            </g>
          )
        })}

        {/* glow layer (behind windows) */}
        <g filter="url(#tw-glow)">
          {flats.map((t, i) => {
            const c = cls(t)
            if (!GLOW[c]) return null
            const [op, sp] = GLOW[c]
            const { x, y } = cellXY(i)
            return <rect key={t.flat_id} className={`halo ${c}`} x={x - sp} y={y - sp} width={WIN_W + 2 * sp} height={WIN_H + 2 * sp} rx="7"
              fill={TONE[c]} opacity={op} style={{ animationDelay: `${(i * 0.29) % 2}s` }} />
          })}
        </g>

        {/* windows */}
        {flats.map((t, i) => {
          const c = cls(t)
          const { x, y, floor } = cellXY(i)
          return (
            <rect key={t.flat_id} className={`win ${c} ${selected === t.flat_id ? 'sel' : ''} ${flash.includes(t.flat_id) ? 'flash' : ''}`}
              x={x} y={y} width={WIN_W} height={WIN_H} rx="3"
              fill={FILL[c] || FILL.idle} stroke={STROKE[c] || '#1f2a37'} strokeWidth={c === 'delayed' || c === 'override' ? 1.4 : 1}
              strokeDasharray={c === 'paused' || c === 'delayed' ? '3 2' : undefined}
              style={{ animationDelay: `${(i * 0.37) % 3}s` }}
              tabIndex={ambient ? -1 : 0}
              aria-label={ambient ? undefined : `${t.flat_id}, floor ${floor}: ${t.alert ? 'suspected fault, ' : ''}${LABEL[c] || c}, ${t.kw} kW`}
              onMouseEnter={(e) => show(e, t)} onFocus={(e) => show(e, t)}
              onMouseLeave={() => setTip(null)} onBlur={() => setTip(null)}
              onClick={() => onSelect?.(t.flat_id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(t.flat_id) } }} />
          )
        })}
        {/* window details (no pointer events): heat fill rising with the cycle, blue "next slot" line,
            ready tick, override bolt */}
        <g pointerEvents="none">
          {flats.map((t, i) => {
            const c = cls(t)
            const { x, y } = cellXY(i)
            if (c === 'heating') {
              const h = Math.max(4, (WIN_H - 4) * cycleShare(t))
              return (
                <g key={`d${t.flat_id}`}>
                  <rect x={x + 2} y={y + WIN_H - 2 - h} width={WIN_W - 4} height={h} rx="2" fill="url(#tw-fill)" className="tw-fillbar" />
                  <rect x={x + 2} y={y + WIN_H - 2 - h} width={WIN_W - 4} height="2" fill="#fff6dc" opacity=".9" className="tw-shimmer"
                    style={{ animationDelay: `${(i * 0.41) % 1.6}s` }} />
                </g>
              )
            }
            if (c === 'queued') return (
              <g key={`d${t.flat_id}`}>
                <line x1={x + 3} x2={x + WIN_W - 3} y1={y + WIN_H + 3} y2={y + WIN_H + 3} stroke="#4da3ff" strokeWidth="5" strokeLinecap="round" opacity=".35" filter="url(#tw-line)" />
                <line className="tw-next" x1={x + 3} x2={x + WIN_W - 3} y1={y + WIN_H + 3} y2={y + WIN_H + 3} stroke="#7cc0ff" strokeWidth="2" strokeLinecap="round"
                  strokeDasharray="6 4" style={{ animationDelay: `${(i * 0.23) % 1.2}s` }} />
              </g>
            )
            if (c === 'ready') return (
              <path key={`d${t.flat_id}`} d={`M${x + WIN_W / 2 - 6} ${y + WIN_H / 2} l4 4 l8 -8`} fill="none" stroke="#06331b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            )
            if (c === 'override') return (
              <path key={`d${t.flat_id}`} className="tw-bolt" d={`M${x + WIN_W / 2 + 2} ${y + 4} l-7 10 h5 l-2 8 l7 -10 h-5 z`} fill="#fff" opacity=".95" />
            )
            if (c === 'delayed') return (
              <text key={`d${t.flat_id}`} x={x + WIN_W / 2} y={y + WIN_H / 2 + 4} textAnchor="middle" fontSize="11" fill="#ffd970" fontFamily="var(--mono)">⏱</text>
            )
            return null
          })}
        </g>

        {/* window mullions for idle glass */}
        {flats.map((t, i) => {
          if (!['idle', 'queued', 'paused', 'no_data'].includes(cls(t))) return null
          const { x, y } = cellXY(i)
          return <line key={`m${t.flat_id}`} x1={x + WIN_W / 2} x2={x + WIN_W / 2} y1={y + 2} y2={y + WIN_H - 2} stroke="#000" strokeOpacity=".25" pointerEvents="none" />
        })}

        {/* budget ceiling (glowing) + hard ceiling */}
        <g pointerEvents="none">
          <line x1={X0 - 4} x2={X1 + 18} y1={yCeil} y2={yCeil} stroke="#ff4d5e" strokeWidth="1.2" strokeDasharray="2 4" />
          <line x1={X0 - 4} x2={X1 + 18} y1={yBudget} y2={yBudget} stroke="#9fe0ff" strokeWidth="4" filter="url(#tw-line)" opacity=".9">
            <animate attributeName="opacity" values=".55;1;.55" dur="3s" repeatCount="indefinite" />
          </line>
          <line x1={X0 - 4} x2={X1 + 18} y1={yBudget} y2={yBudget} stroke="#e8f8ff" strokeWidth="1.4" />
          <text x={X1 + 24} y={yCeil + 3} fontSize="10" fill="#ff8a95" fontFamily="var(--mono)">{ceilingKw} kW ceiling</text>
          <text x={X1 + 24} y={yBudget + 4} fontSize="11" fill="#d8f3ff" fontFamily="var(--mono)" fontWeight="500">{budgetKw} kW budget</text>
          {yLoad != null && !ambient && (
            <text x={X1 + 24} y={Math.max(yLoad + 4, yBudget + 22)} fontSize="11" fill={over ? '#ff8a95' : '#ffad3b'} fontFamily="var(--mono)">▸ {load} kW now</text>
          )}
        </g>

        {/* fault rings: a pulsing red ring around every flat with an open alert */}
        {!ambient && flats.map((t, i) => {
          if (!t.alert) return null
          const { x, y } = cellXY(i)
          return (
            <g key={`ring${t.flat_id}`} pointerEvents="none">
              <rect className="tw-ring" x={x - 6} y={y - 6} width={WIN_W + 12} height={WIN_H + 12} rx="8" fill="none" stroke="#ff4d5e" strokeWidth="2" />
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
            <rect x={X1 + 22} y={GROUND - 42} width="78" height="42" rx="4" fill="#0f151d" stroke={pumpKw > 0 ? '#2ec4b6' : '#2a3646'} />
            <g transform={`translate(${X1 + 42} ${GROUND - 21})`}>
              <circle r="12" fill="none" stroke={pumpKw > 0 ? '#2ec4b6' : '#3a4656'} strokeWidth="1.5" />
              <g className="tw-fan"><path d="M0 -9 L3 0 L0 9 L-3 0 Z M-9 0 L0 -3 L9 0 L0 3 Z" fill={pumpKw > 0 ? '#2ec4b6' : '#3a4656'} /></g>
            </g>
            <text x={X1 + 60} y={GROUND - 24} fontSize="9" fill={pumpKw > 0 ? '#7fe3d8' : '#5b6878'} fontFamily="var(--mono)">PUMP</text>
            <text x={X1 + 60} y={GROUND - 11} fontSize="10" fill={pumpKw > 0 ? '#c8fff8' : '#5b6878'} fontFamily="var(--mono)" fontWeight="600">{pumpKw > 0 ? `${pumpKw} kW` : 'OFF'}</text>
          </g>
        )}

        {/* ground */}
        <line x1="24" x2={X1 + 60} y1={GROUND + 1} y2={GROUND + 1} stroke="#2a3646" />
        <text x={(X0 + X1) / 2} y={GROUND + 22} textAnchor="middle" fontSize="10" fill="#4d5b6d" fontFamily="var(--mono)" letterSpacing="2">
          {ambient ? 'GRIDGUARD · 50 FLATS' : `${heating} HEATING · ${flats.filter((f) => cls(f) === 'ready').length} READY · 50 FLATS`}
        </text>
      </svg>
      {tip && (
        <div className="tower-tip" style={{ left: tip.x, top: tip.y }}>
          <div><b>{tip.f.flat_id}</b> · floor {cellXY(flats.indexOf(tip.f)).floor}{tip.f.alert && <span style={{ color: '#ff8a95' }}> · ⚠ suspected fault</span>}</div>
          <div className="muted"><i className="tip-dot" style={{ background: TONE[cls(tip.f)] || '#3a4656' }} />{LABEL[cls(tip.f)] || tip.f.state} · <b>{tip.f.kw}</b> kW</div>
          {tip.f.plan?.next && <div className="tiny" style={{ color: '#9fd0ff' }}>next heat-up {fmtTime(tip.f.plan.next)} IST</div>}
          {tip.f.plan?.eta && <div className="tiny" style={{ color: '#ffd970' }}>earliest ready {fmtTime(tip.f.plan.eta)} IST</div>}
          <div className="dim tiny">{tip.f.tank_l} L · {tip.f.rated_kw} kW · plan v{tip.f.plan_version}{tip.f.last_seen ? ` · seen ${fmtTime(tip.f.last_seen)} IST` : ''}</div>
        </div>
      )}
    </div>
  )
}

export function TowerLegend({ twin }) {
  const n = {}
  ;(twin || []).forEach((t) => { const c = cls(t); n[c] = (n[c] || 0) + 1 })
  const items = [
    ['heating', 'linear-gradient(0deg,#ff7a12 0 60%,#3a1d08 60%)', '#ffb45c'],
    ['ready', 'radial-gradient(#c9ffe0,#3ddc84 55%,#14834a)', '#3ddc84'],
    ['queued', 'linear-gradient(#111821 0 70%,#7cc0ff 70%)', '#2b4766'],
    ['delayed', 'repeating-linear-gradient(45deg,#231c08 0 3px,#5a4712 3px 5px)', '#ffc83d'],
    ['override', 'radial-gradient(#ffd6ee,#ff5cb8 50%,#c2187a)', '#ff8fcf'],
    ['alert', 'linear-gradient(#ff8a95,#d61f33)', '#ff6b78'],
    ['paused', '#15202c', '#7e9bb8'],
    ['idle', '#151d27', '#2a3646'],
    ['opt_out', 'repeating-linear-gradient(45deg,#10161e 0 3px,#2a3646 3px 5px)', '#2a3646'],
  ]
  const short = { heating: 'Heating now', ready: 'Hot water ready', queued: 'Next slot', delayed: 'Delayed (ETA)',
    override: 'Manual override', alert: 'Suspected fault', paused: 'Paused', idle: 'Idle', opt_out: 'Opted out' }
  return (
    <div className="tower-legend">
      {items.map(([k, bg, border]) => (
        <span key={k} className={`lg ${k} ${twin && !n[k] ? 'zero' : ''}`}>
          <i style={{ background: bg, borderColor: border, boxShadow: TONE[k] && k !== 'paused' ? `0 0 8px ${TONE[k]}88` : 'none' }} />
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
