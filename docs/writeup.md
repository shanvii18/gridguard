# GridGuard: hot water on time, and a building that stays within its power budget

> Every building figure here is **modelled** (a simulated 50-flat building), not measured site data.

**Team Alpha (4GV9E4):** Shanvi Verma, Manas Mishra · AWS Winter Hacks 2026
**Live app:** https://gridguard.amplify.app · **Video:** https://youtu.be/WxCjrj9bVeg · **Code:** https://github.com/shanvii18/gridguard

## The problem
Anyone who has lived in an Indian apartment or hostel knows the winter morning rush: everyone wants hot water before 8, so every geyser goes on at once. We wanted the water to be ready on time without the whole building fighting for the same power.

In an Indian apartment building, most storage geysers switch on in the same 30 minutes before office and
college. For example, a 50-flat building with a 30 kW base load and 30 geysers of 2 kW each reaches about **90 kW**, but
its 100 kVA supply safely gives about **72 kW**. The risk is tripped breakers, a stressed transformer and an
expensive sanctioned-load upgrade. Residents don't care *when* their geyser runs; they care that the water is
hot *when they need it*.

## What we built
GridGuard lets residents say **when** they need hot water, and decides **when each geyser heats** so the
building stays under a 68 kW planning budget (4 kW below the 72 kW ceiling).

1. **Smart pre-heat:** a ready-by time becomes computed heating slots for that flat (Resident view: pick a time, press **Save**).
2. **Recurring routines:** daily, weekday, weekend or chosen days, in IST.
3. **Dynamic load balancing:** when the water pump or base load changes, capacity is recomputed and the plan is redone within seconds (Control room: **Water pump ON** / **Pump OFF**).
4. **Automatic fairness:** earliest deadline first; unavoidable delays rotate between flats. No credits, no penalties.
5. **50-device digital twin:** every flat's live state (heating, queued, paused, idle, override) in the Control room; **Under the hood** lights each AWS stage only from live data.
6. **Live comparison:** without GridGuard vs individual timers vs GridGuard on identical mornings.
7. **Heating calculator:** tank volume, inlet and target temperature, rated power and loss factor, all editable.
8. **Impact metrics:** peak kW, minutes above the limit, ready-on-time %, modelled kWh and cost.
9. **Offline and opt-in:** cached schedules keep running under a safe local budget (**Cut internet** / **Restore internet**); residents can opt out or back in; **Heat now** never bypasses the budget.
10. **Fault detection:** a physics-based energy check flags a suspected stuck thermostat (**Simulate stuck thermostat**, then **Fix it**).
11. **Admin summary:** three plain-language bullets grounded in the computed metrics. The live site uses the deterministic template; the Amazon Bedrock path is built and number-checked but switched off (it is a paid service).
12. **Privacy and benchmark:** residents see only their own flat; 100 seeded mornings with identical inputs.

Also built once those twelve worked on AWS:
- **Urgent hot water:** "Heat now" goes first in line, but only inside free capacity; it never pushes the building over 68 kW.
- **Cold-wave adjustment (approximate):** a colder inlet estimate makes heat-ups longer, so they start earlier (**Cold wave** button).
- **Overload warning (heuristic):** the Control room shows "Overload risk in ~N min" (or "No overload expected") from the recent load trend and the planned geysers. It is not a trained model.
- **Quick warm / Full hot** (40 °C or 55 °C) and **vacation mode** (no heating until the return date, routines resume after).

## How it works
- **Physics:** heating time `t = m × 4.186 × ΔT / P × 1.25` (loss factor). A 15 L tank from 12 to 55 °C at 2 kW takes about 28 min.
- **Scheduler:** greedy and deadline-aware, in 5-minute slots over a 90-minute window before each ready-by time.
  - Each slot's forecast base load plus scheduled geysers must stay ≤ 68 kW.
  - Earliest deadline first; ties go to a tie-break that changes every day, so the same flat doesn't always wait.
  - At most two heating segments per flat, and a 15-minute plan lock except for safety events (pump or load jump).
  - If a flat can't be ready in time, it gets an honest earliest-ready time (ETA) instead of a broken promise.
- **Fault rule:** a cycle is flagged when its energy exceeds 1.3 × the physics model's energy for that tank and target, **and** the geyser is drawing ≥ 90 % of its rated power. It is rule-based, not ML, and advisory only: it never switches a geyser off.
- **Offline:** each geyser caches a versioned plan and rejects older versions. While the cloud is unreachable, only valid cached segments run, under a conservative local budget. On reconnect, everything reports in and the cloud replans.

## Where AWS fits
| Service | What it does in GridGuard |
|---|---|
| AWS IoT Core | MQTT broker for 50 virtual geysers + building meter; topic rules route telemetry; plans go back on `gridguard/cmd/{flat}` |
| AWS Lambda | Ingest (validate, store, fault check, replan trigger), Scheduler (versioned plans → IoT commands), API, Cognito onboarding trigger |
| Amazon DynamoDB | Devices, telemetry (TTL), requests, versioned plans, metrics, alerts (on-demand) |
| Amazon API Gateway | HTTP API with a Cognito JWT authorizer and throttling |
| Amazon Cognito | Email sign-up, admin and resident groups; residents are bound to their flat |
| Amazon EventBridge | Replans every 5 minutes as a safety net |
| Amazon Bedrock | Optional admin summary from computed metrics, number-checked; deterministic template if unavailable (the live site currently uses the template) |
| AWS Amplify Hosting | The React web app, deployed on every push |
| Amazon CloudWatch | Logs, fault-alert log lines, Lambda metrics |
| AWS Budgets | Spending alert on the account |
| AWS SAM | The whole backend as one template (`infra/template.yaml`) |

## Results (modelled: 100 seeded mornings × 50 flats, identical inputs)
| Mode | Avg peak | Worst peak | Mornings above 72 kW | Min above 68 kW per morning | Ready on time | Energy / cost per morning |
|---|---|---|---|---|---|---|
| Without GridGuard | 80.3 kW | 96.3 kW | 95 / 100 | 34.5 | 76.7 % | 58.7 kWh · ₹470 |
| Individual timers | 82.2 kW | 100.4 kW | 95 / 100 | 31.4 | 99.1 % | 58.7 kWh · ₹470 |
| **GridGuard** | **67.4 kW** | **70.6 kW** | **0 / 100** | **0.2** | **99.1 %** | 58.5 kWh · ₹468 |

Cost uses an assumed scenario tariff of ₹8/kWh for the whole building.

- The average morning peak is **16 % lower than without GridGuard** (18 % lower than timers), and the worst morning drops from 96.3 kW to 70.6 kW.
- **Every flat GridGuard schedules was ready on time on all 100 mornings.** The 0.9 % that were late are the two flats that opted out (F13, F37). Their geysers run on their own thermostat, the same in every mode.
- **Fairness under stress:** with a much heavier morning base load (a 20 kW bump instead of 9 kW), some delays can't be avoided. They fell on 7 different flats, and no flat was late on more than one morning. The building still never went above 72 kW. (`simulator/benchmark.py --morning-bump-kw 20`)
- **The bill stays about the same (₹468–470 per morning); the win is the peak.** Every mode heats the same water, so energy is about the same. What changes is the peak the supply must carry: 70.6 kW at worst instead of 96.3–100.4 kW. That is what decides whether breakers trip and whether the society must pay for a bigger sanctioned load.
- The fault check raised **0 false alarms** across the benchmark. A stuck thermostat was flagged on average **8.3 min (15 L) / 13.5 min (25 L)** after a healthy cycle would have ended.

## Seen working on AWS (live runs, Dec 17–19)
The 50 geysers are simulated, but they talk to the real AWS stack over IoT Core, and every step below was checked in DynamoDB and CloudWatch.
- **Pre-heat:** 30 morning requests → 30 plans → every command accepted by its geyser; 20 geysers heated together at about 62 kW, never above 68 kW. A ready-by time set in the web app became a plan and a command in about 3 seconds.
- **Load balancing:** switching the water pump on or off triggered a new plan within seconds, and the building stayed at 58–59 kW.
- **Fault:** **Simulate stuck thermostat** on F07 opened exactly one alert in the Control room (1.24 kWh against a 1.22 kWh threshold, using a labelled demo fast-forward); **Fix it** resolved the alert.
- **Offline:** after **Cut internet**, 18 geysers kept heating from their cached plans; after **Restore internet** every plan was resent.
- **Privacy:** the API refused a resident of F01 who asked for F02's plan (HTTP 403); a newly signed-up resident landed straight in their own flat's view.
- **Fairness:** with 48 crowded requests and the pump on, the flats that could not fit got an honest "earliest ready at" time instead of a broken promise.
- **Opt-out and opt-in:** a flat that opted out and back in got its plan re-issued under a new version.
- **Final check of the web app (Dec 19, 00:51–01:01 IST):** **Under the hood** showed all six AWS stages live; 20 geysers at 63–68 kW; water pump on → new plan in 6 s, load 66.8–67.5 kW; a stuck thermostat on F07 → alert in about 73 s, fixed → resolved; today's peak 67.2 kW with 0 minutes over the budget.

## Limits and next steps
- Everything is simulated: virtual geysers and an assumed building (22–31 kW base load, 5 kW pump). A pilot needs smart plugs or relay modules and a real meter feed.
- The fault rule needs a realistic inlet temperature. Without an inlet estimate, a very cold inlet together with a very low target can false-alarm; the cold-wave inlet estimate removes this, but it is a building-level approximation.
- Self sign-up assigns the chosen flat immediately (a demo trade-off); a real society would verify residents.
- The overload warning is a trend heuristic, not a forecast model. The tank estimate in the resident view assumes the tank stays hot (no cooling model).
- Next: a real pilot building (meter + smart plugs), shared-bathroom batching, tariff-aware scheduling, and hostels, PGs and hotels.

## AI coding tools used
- **Claude Code** (Anthropic): code, tests, infrastructure template and documentation, reviewed and run by the team.
- **Claude** (Anthropic): design previews and help with editing the demo video.
- **ElevenLabs:** AI voice-over in the demo video (free plan).

## Team
- **Shanvi Verma** (lead): AWS architecture, security, IoT, Lambdas, API, Cognito, web app, deployment.
- **Manas Mishra:** simulator, heating physics, scheduler, fault detection, benchmark.
