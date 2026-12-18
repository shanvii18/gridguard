import { cls } from './Tower'

/* Flats GridGuard is not scheduling right now: opted out (own timer) or on a manual override.
   Their power counts as uncontrolled load, so the scheduler plans everyone else around them. */
export default function OverrideList({ twin = [] }) {
  const rows = twin.filter((t) => ['opt_out', 'override'].includes(cls(t)) || t.state === 'override')
    .map((t) => ({ ...t, kind: cls(t) === 'opt_out' ? 'Opted out · own timer' : 'Manual override' }))
    .sort((a, b) => a.flat_id.localeCompare(b.flat_id))
  return (
    <section className="panel">
      <div className="panel-head">
        <div><div className="eyebrow">Not scheduled by GridGuard</div><h2 style={{ marginTop: 6 }}>Overrides and opt-outs</h2></div>
        <span className="pill">{rows.length} flat{rows.length === 1 ? '' : 's'}</span>
      </div>
      {rows.length === 0 ? <p className="muted small">Every flat is scheduled by GridGuard.</p> : (
        <ul className="ovr-list">
          {rows.map((t) => (
            <li key={t.flat_id}>
              <b className="mono">{t.flat_id}</b>
              <span className={`ovr-kind ${t.kind.startsWith('Manual') ? 'man' : ''}`}>{t.kind}</span>
              <span className="mono ovr-kw">{t.kw > 0 ? `${Number(t.kw).toFixed(1)} kW now` : 'idle'}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="footnote">Their power is counted as uncontrolled load; GridGuard plans everyone else around it, still under the budget.</p>
    </section>
  )
}
