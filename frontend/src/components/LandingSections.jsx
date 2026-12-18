import { BENCH } from './HeroLanding'

/* Owner-focused sections under the sign-in card: how it works, impact (benchmark figures only), fail-safes,
   privacy, FAQ, footer. Every number here comes from BENCH (the 100-morning benchmark). */

const STEPS = [
  ['Residents say when', 'Each resident sets a ready-by time once ("hot by 7:30 on weekdays"), or taps Heat now. No slots to book.'],
  ['GridGuard plans the building', 'Every few minutes it fits all heat-ups under the 68 kW budget, earliest deadline first, and re-plans in seconds when the water pump starts.'],
  ['Geysers follow their plan', 'Each geyser keeps its own copy of the plan, so it still runs safely if the internet drops.'],
]

const SAFE = [
  ['Never over the budget', 'Even urgent "Heat now" goes first only inside spare power. If the building is full, the resident sees the earliest time instead.'],
  ['Works offline', 'Geysers keep their saved plan with a conservative local limit. Old commands are rejected when the link comes back.'],
  ['Advisory fault alerts', 'A physics check flags a suspected stuck thermostat for the manager. GridGuard never switches a geyser off on its own.'],
  ['Opt out any time', 'A resident can hand the geyser back to its own timer with one switch, and switch back later.'],
  ['Each flat sees only itself', 'Residents can open only their own flat; the building view is for the manager. Passwords are held by Amazon Cognito and readable by no one.'],
  ['AI never controls geysers', 'The optional manager summary only restates numbers that were computed and checked first.'],
]

const FAQ = [
  ['Will residents have to change their routine?', 'No. They say when they need hot water; GridGuard picks when to heat. Most people never notice the change, except that the power stays on.'],
  ['Does it cut the electricity bill?', `Not by much, and we say so: the same water is heated (${BENCH.kwh.timer} → ${BENCH.kwh.gridguard} kWh per modelled morning). The gain is the peak your supply has to carry.`],
  ['What happens when everyone needs water at once?', 'Deadlines go first. If a few flats cannot be ready on time, they see the earliest time, and these delays rotate so the same flat is not always last.'],
  ['What if a resident needs hot water right now?', '"Heat now" puts them first in line, as long as the building has spare power. It never pushes the building over its budget.'],
  ['Is this tested on a real building?', `Not yet. Everything here runs on a simulated building of 50 geysers on AWS, and every result is modelled (${BENCH.mornings} seeded mornings), not measured. A real building would need a connected switch on each geyser.`],
  ['What runs it?', 'AWS: IoT Core (geyser messages), Lambda (scheduler, API, fault check), DynamoDB (data), API Gateway and Cognito (secure sign-in), EventBridge (5-minute re-plan), Amplify (this site).'],
]

export default function LandingSections() {
  const b = BENCH
  return (
    <div className="land">
      <section className="land-sec" aria-labelledby="how-h">
        <div className="eyebrow">How it works</div>
        <h2 id="how-h">Three steps, no booking</h2>
        <ol className="how">
          {STEPS.map(([t, d], i) => <li key={t}><b className="n">{i + 1}</b><div><h3>{t}</h3><p>{d}</p></div></li>)}
        </ol>
      </section>

      <section className="land-sec" aria-labelledby="impact-h">
        <div className="eyebrow">What it means for the building</div>
        <h2 id="impact-h">Your supply carries a smaller morning peak</h2>
        <p className="muted">Individual timers → GridGuard, same {b.mornings} modelled mornings, same residents and hot water.</p>
        <div className="impact">
          <div><div className="k">Average morning peak</div><div className="vv"><s>{b.peakAvg.timer}</s> → <b>{b.peakAvg.gridguard}</b> kW</div></div>
          <div><div className="k">Worst morning</div><div className="vv"><s>{b.peakWorst.timer}</s> → <b>{b.peakWorst.gridguard}</b> kW</div></div>
          <div><div className="k">Minutes over the 68 kW budget</div><div className="vv"><s>{b.overBudgetMin.timer}</s> → <b>{b.overBudgetMin.gridguard}</b> per morning</div></div>
          <div><div className="k">Mornings above the 72 kW supply</div><div className="vv"><s>{b.overSupply.timer}</s> → <b>{b.overSupply.gridguard}</b> of {b.mornings}</div></div>
        </div>
        <p className="footnote">Modelled, not measured. Building figures are planning assumptions (100 kVA supply, 68 kW planning budget).</p>
      </section>

      <section className="land-sec" aria-labelledby="safe-h">
        <div className="eyebrow">Fail-safe and private</div>
        <h2 id="safe-h">Built so a bad moment stays small</h2>
        <div className="safe">
          {SAFE.map(([t, d]) => <div key={t}><h3>{t}</h3><p>{d}</p></div>)}
        </div>
      </section>

      <section className="land-sec" aria-labelledby="faq-h">
        <div className="eyebrow">Questions</div>
        <h2 id="faq-h">Frequently asked</h2>
        <div className="faq">
          {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>

      <footer className="land-foot">
        <div><b>GridGuard</b> · hot water on time, power within budget</div>
        <div>Team Alpha · AWS Winter Hacks 2026 · <a href="https://github.com/shanvii18/gridguard" target="_blank" rel="noreferrer">Source on GitHub</a></div>
        <div className="dim">Simulated building of 50 flats. All results are modelled, not measured.</div>
      </footer>
    </div>
  )
}
