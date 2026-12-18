import { fmtTime } from '../time'
import { lastSeenMs, LIVE_SECONDS } from './ActionFeed'
import { AwsIcon } from './icons'

/*
  "Under the hood": the AWS path behind the control room as one live pipeline. A node lights up only when
  the data this page just received proves it (a fresh reading, a recent re-plan, plans held by geysers,
  this response itself). Energy flows along the links only while the building is live. Details sit in
  each node's tooltip so the card stays short.
*/

const secs = (ms) => Math.max(0, Math.round((Date.now() - ms) / 1000))

export default function UnderTheHood({ data, lastReplanAt, offline }) {
  const seen = lastSeenMs(data)
  const age = seen ? secs(seen) : null
  const live = age != null && age <= LIVE_SECONDS
  const planned = (data?.twin || []).filter((t) => t.plan_version > 0).length
  const replanAge = lastReplanAt ? secs(lastReplanAt) : null
  const nodes = [
    { k: 'iot', name: 'IoT Core', ok: live, stat: live ? `${age}s ago` : 'no signal',
      tip: `50 virtual geysers + building meter publish readings. ${seen ? `Last message ${fmtTime(new Date(seen).toISOString())} IST.` : ''}` },
    { k: 'lambda', name: 'Lambda', ok: live, stat: live ? 'checked' : 'idle', tip: 'Ingest Lambda checks each reading (fault rule) and stores it.' },
    { k: 'db', name: 'DynamoDB', ok: live, stat: live ? 'stored' : 'idle', tip: 'Readings, plans and alerts are stored and read back for this page.' },
    { k: 'clock', name: 'EventBridge', ok: replanAge != null && replanAge < 400, stat: replanAge != null ? `re-plan ${replanAge}s` : 'every 5 min',
      tip: 'Wakes the scheduler Lambda every 5 minutes, and at once when the load jumps.' },
    { k: 'geyser', name: 'Geysers', ok: live && planned > 0, stat: planned ? `${planned} plans` : 'no plans', tip: 'Each geyser receives its plan over IoT Core and caches it.' },
    { k: 'key', name: 'API + Cognito', ok: !!data, stat: data ? 'signed in' : 'connecting', tip: `This page, signed in as building admin.${data ? ` Updated ${fmtTime(data.generated_at)} IST.` : ''}` },
  ]
  const n = nodes.filter((x) => x.ok).length
  const state = offline ? 'off' : live ? 'live' : 'idle'
  return (
    <section className={`panel uth2 ${state}`} aria-label="Under the hood: AWS pipeline">
      <div className="uth2-head">
        <span className="eyebrow">Under the hood · AWS</span>
        <span className={`uth-count ${offline ? 'off' : n === nodes.length ? 'all' : ''}`}>
          {offline ? 'cloud offline · fail-safe on' : `${n}/${nodes.length} live`}
        </span>
      </div>
      <ol className="uth2-flow">
        {nodes.map((x, i) => {
          const s = offline && i < 5 ? 'off' : x.ok ? 'ok' : 'wait'
          return (
            <li key={x.name} className={s} title={x.tip}>
              {i > 0 && <span className={`uth2-link ${nodes[i - 1].ok && x.ok && !offline ? 'flow' : ''}`} aria-hidden="true" />}
              <span className="uth2-node"><AwsIcon k={x.k} /></span>
              <b>{x.name}</b>
              <em>{s === 'off' ? 'cached plan' : x.stat}</em>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
