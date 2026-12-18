// "Today's impact" card: what the live building did in the recent window, next to the modelled
// average without GridGuard. Every figure comes from the API's load trace or the benchmark data.
import { useState } from 'react'
import { BENCH } from '../simdata'
import { toast } from './Toaster'

const BUCKET_MIN = 5

export function impactFrom(trace, budget, ceiling) {
  const rows = trace.filter((r) => r.total_kw != null)
  if (!rows.length) return null
  const peak = Math.max(...rows.map((r) => r.total_kw))
  return {
    peak,
    overBudgetMin: rows.filter((r) => r.total_kw > budget).length * BUCKET_MIN,
    overCeilingMin: rows.filter((r) => r.total_kw > ceiling).length * BUCKET_MIN,
    spareNow: Math.max(0, budget - rows.at(-1).total_kw),
    windowMin: rows.length * BUCKET_MIN,
  }
}

export default function TodayImpact({ trace, budget, ceiling }) {
  const [copied, setCopied] = useState(false)
  const x = impactFrom(trace, budget, ceiling)
  const unmanaged = BENCH.peakAvg.unmanaged
  if (!x) return (
    <section className="panel impact-card">
      <p className="eyebrow">Today's impact · simulated building</p>
      <h2>No live readings in the last 2 hours.</h2>
      <p className="muted">Start the building feed and this card fills in from real readings.</p>
    </section>
  )
  const below = Math.max(0, unmanaged - x.peak)
  const text = `GridGuard, simulated 50-flat building (last ${x.windowMin} min): peak ${x.peak.toFixed(1)} kW vs ${unmanaged.toFixed(1)} kW modelled average without GridGuard; ${x.overBudgetMin} min above the ${budget} kW budget; ${x.overCeilingMin} min above the ${ceiling} kW supply; ${x.spareNow.toFixed(1)} kW spare now. Simulated, not measured.`
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: "GridGuard · today's impact", text })
      else { await navigator.clipboard.writeText(text); setCopied(true); toast('Summary copied') }
    } catch { /* user closed the share sheet */ }
  }
  return (
    <section className="panel impact-card">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Today's impact · last {x.windowMin} min · simulated building</p>
          <h2>Peak {x.peak.toFixed(1)} kW, {below.toFixed(1)} kW under the average without GridGuard.</h2>
        </div>
        <button type="button" className="btn ghost" onClick={share}>{copied ? 'Copied' : 'Share'}</button>
      </div>
      <div className="impact-tiles">
        <div><b className="mono">{x.peak.toFixed(1)}<small> kW</small></b><span>Peak in window</span></div>
        <div><b className="mono">{unmanaged.toFixed(1)}<small> kW</small></b><span>Without GridGuard, modelled avg</span></div>
        <div><b className="mono">{x.overBudgetMin}<small> min</small></b><span>Above the {budget} kW budget</span></div>
        <div><b className="mono">{x.overCeilingMin}<small> min</small></b><span>Above the {ceiling} kW supply</span></div>
        <div><b className="mono">{x.spareNow.toFixed(1)}<small> kW</small></b><span>Spare under the budget now</span></div>
      </div>
      <p className="footnote">Simulated, not measured. Live figures from 5-minute readings of the simulated building; the comparison is the {BENCH.mornings}-morning benchmark average.</p>
    </section>
  )
}
