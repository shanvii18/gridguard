import { useState } from 'react'
import { fmtTime } from '../time'
import { lastSeenMs, LIVE_SECONDS } from './ActionFeed'
import { BuiltOnAws } from './LandingSections'

/*
  "Under the hood": the AWS path behind the control room. A stage is ticked only when the data this page
  just received proves it (a fresh reading, a plan version that moved, this response itself). Otherwise it
  says what it is waiting for. During a cloud outage it shows the fail-safe instead.
*/

const secs = (ms) => Math.max(0, Math.round((Date.now() - ms) / 1000))

export default function UnderTheHood({ data, lastReplanAt, offline }) {
  const [open, setOpen] = useState(false)
  const seen = lastSeenMs(data)
  const age = seen ? secs(seen) : null
  const live = age != null && age <= LIVE_SECONDS
  const planned = (data?.twin || []).filter((t) => t.plan_version > 0).length
  const replanAge = lastReplanAt ? secs(lastReplanAt) : null
  const stages = [
    { svc: 'AWS IoT Core', what: '50 virtual geysers and the building meter publish readings', ok: live,
      ev: live ? `last message ${age} s ago` : seen ? `last message ${fmtTime(new Date(seen).toISOString())} IST` : 'no messages yet' },
    { svc: 'AWS Lambda (ingest) → Amazon DynamoDB', what: 'each reading is checked (fault rule) and stored', ok: live,
      ev: live ? 'reading stored and read back for this page' : 'waiting for a fresh reading' },
    { svc: 'Amazon EventBridge → AWS Lambda (scheduler)', what: 're-plans every 5 minutes, and at once when load jumps', ok: replanAge != null && replanAge < 400,
      ev: replanAge != null ? `re-plan seen ${replanAge} s ago` : 'waiting for the next re-plan (every 5 min)' },
    { svc: 'AWS IoT Core → geysers', what: 'each geyser receives and caches its plan', ok: live && planned > 0,
      ev: planned ? `${planned} flats hold a plan` : 'no plans yet' },
    { svc: 'Amazon API Gateway + Amazon Cognito', what: 'this page, signed in as building admin', ok: !!data,
      ev: data ? `updated ${fmtTime(data.generated_at)} IST` : 'connecting' },
  ]
  const n = stages.filter((s) => s.ok).length
  return (
    <section className={`panel uth ${open ? 'open' : ''}`}>
      <button className="drawer-head" aria-expanded={open} aria-controls="uth-body" onClick={() => setOpen((o) => !o)}>
        <span><span className="eyebrow">Under the hood</span><span className="drawer-sub">which AWS service is doing what, proven by live data</span></span>
        <span className="drawer-right">
          <span className={`uth-count ${offline ? 'off' : n === stages.length ? 'all' : ''}`}>{offline ? 'cloud offline' : `${n}/${stages.length} confirmed`}</span>
          <span className="chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
        </span>
      </button>
      {open && (
        <div id="uth-body" className="drawer-body">
          {offline && (
            <div className="uth-failsafe" role="status"><b>Cloud offline · fail-safe active.</b> Each geyser follows the plan it already saved, under a conservative local limit. Nothing new reaches AWS until the link is back.</div>
          )}
          <ol className="uth-flow">
            {stages.map((s, i) => (
              <li key={s.svc} className={offline && i < 4 ? 'off' : s.ok ? 'ok' : 'wait'}>
                <span className="uth-dot" aria-hidden="true">{offline && i < 4 ? '×' : s.ok ? '✓' : ''}</span>
                <div><b>{s.svc}</b><span>{s.what}</span><em>{offline && i < 4 ? 'paused while the cloud is offline' : s.ev}</em></div>
              </li>
            ))}
          </ol>
          <p className="tiny dim" style={{ margin: '10px 0 14px' }}>Press a demo button to follow one action step by step; each step ticks only when AWS data shows it happened.</p>
          <BuiltOnAws compact />
        </div>
      )}
    </section>
  )
}
