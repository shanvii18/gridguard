# GridGuard: short writeup for the submission form

Same facts as `docs/writeup.md` (the full version). Pick the length the form allows.

---

## Version A (about 400 words)

**Problem.** Every winter morning, everyone wants hot water before 8, so every geyser goes on at once. In Indian apartment buildings, most geysers switch on in the same 30 minutes before office and college. A 50-flat building can need about 90 kW while its supply safely gives about 72 kW: tripped breakers and a costly bigger sanctioned load. Residents only care that the water is hot when they need it.

**What we built.** GridGuard lets residents say when they need hot water, and decides when each geyser heats so the building stays under a 68 kW budget. Residents set a time or routine and get a plan or an honest ETA; they can press Heat now, opt out, or go on vacation. The manager sees a live 50-flat digital twin, the power gauge, fault alerts and a three-mode comparison. Scheduling is deadline-first with rotating delays (no credits, no penalties). A physics rule flags stuck thermostats. Cached plans keep running offline. Residents see only their own flat.

**How AWS fits.**
- AWS IoT Core: MQTT for 50 virtual geysers and the building meter; plans go back as commands.
- AWS Lambda: ingest and fault check, scheduler, API, sign-up trigger.
- Amazon DynamoDB: devices, telemetry, requests, versioned plans, metrics, alerts.
- Amazon EventBridge: replans every 5 minutes as a safety net.
- Amazon API Gateway: HTTP API with a Cognito JWT authorizer and throttling.
- Amazon Cognito: email sign-up, admin and resident roles.
- AWS Amplify Hosting: the React web app.
- Amazon CloudWatch: logs and alert lines.
- AWS Budgets: spending alert.
- AWS SAM: the whole backend as one template.
- Amazon Bedrock: optional admin summary, built but switched off (paid); the site uses a fixed template.

**Results (modelled, simulated 50-flat building, 100 mornings).** Average morning peak 80.3 kW without GridGuard and 82.2 kW with individual timers, versus 67.4 kW with GridGuard (16 % and 18 % lower). Worst morning 96.3 / 100.4 kW versus 70.6 kW. Mornings above the 72 kW supply: 95 of 100 without, 0 with GridGuard. Every managed flat was on time on all 100 mornings (99.1 % overall; the late ones opted out). The bill stays the same (₹468–470, same water); the win is the peak. Fault check: 0 false alarms, stuck thermostat caught 8.3 min (15 L) / 13.5 min (25 L) after a normal cycle. On AWS, Water pump ON gave a new plan in about 6 seconds.

**AI tools used.** Claude Code (code, tests, infrastructure, docs), Claude (design previews, video editing help), ElevenLabs (video voice-over).

**Team.** Shanvi Verma (lead), Manas Mishra. Team Alpha (4GV9E4).

**Links.** Repo: https://github.com/shanvii18/gridguard · Live app: https://gridguard.amplify.app · Video: https://youtu.be/WxCjrj9bVeg

---

## Version B (under 100 words)

GridGuard keeps a 50-flat building's morning geyser rush within its power supply. Residents say when they need hot water; GridGuard decides when each geyser heats, keeping the building under a 68 kW budget. It runs on AWS: IoT Core, Lambda, DynamoDB, EventBridge, API Gateway, Cognito, Amplify, CloudWatch and SAM. In a simulated building over 100 mornings, the average peak fell from 80.3 to 67.4 kW (−16 %), no morning went above the 72 kW supply (95 did without it), and every managed flat was ready on time. Modelled, not measured.

---

## Version C (tagline)

Hot water on time. Power within budget: GridGuard schedules every geyser so the building never overloads.
