import { fmtTime } from '../time'

const SHORT = { heating: '🔥 heat', queued: '⏳ queued', paused: '⏸ paused', idle: 'idle', override: '⚡ manual', no_data: 'no data' }

/** Playbook #05: 50-device digital twin. Text label in every cell, so state never relies on colour. */
export default function TwinGrid({ twin }) {
  const heating = twin.filter((t) => t.state === 'heating').length
  return (
    <div className="card">
      <div className="card-head">
        <h2>Digital twin: 50 flats</h2>
        <span className="muted small num">{heating} heating · {twin.filter((t) => t.state === 'queued').length} queued · {twin.filter((t) => t.mode === 'opt_out').length} opted out</span>
      </div>
      <div className="twin">
        {twin.map((t) => (
          <div key={t.flat_id} className={`cell ${t.mode === 'opt_out' ? 'opt_out' : t.state} ${t.alert ? 'alert' : ''}`}
            title={`${t.flat_id}: ${t.state}, ${t.kw} kW, ${t.tank_l} L / ${t.rated_kw} kW, plan v${t.plan_version}${t.last_seen ? `, seen ${fmtTime(t.last_seen)} IST` : ''}`}>
            <div className="id">{t.flat_id}</div>
            <div>{t.alert ? '⚠ fault' : t.mode === 'opt_out' ? 'opted out' : SHORT[t.state] || t.state}</div>
          </div>
        ))}
      </div>
      <div className="legend">
        <span><span className="swatch" style={{ background: 'var(--series-3)' }} />heating</span>
        <span><span className="swatch" style={{ border: '2px solid var(--series-1)' }} />queued</span>
        <span><span className="swatch" style={{ border: '2px dashed var(--series-2)' }} />manual override</span>
        <span><span className="swatch" style={{ outline: '3px solid var(--critical)' }} />⚠ suspected fault</span>
      </div>
    </div>
  )
}
