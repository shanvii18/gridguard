# GridGuard demo video: shot list (≤ 2:55)

For the person recording. The video must stay under 3:00, show AWS working, and never show the yellow DEMO DATA banner.
All benchmark numbers are **modelled, not measured**: say so once on screen and once in the voice-over.

## Before you record (10 min)

1. Open https://gridguard.amplify.app in a fresh browser window (incognito is fine), 1440 px wide, zoom 100 %.
2. Start the simulator (it stops by itself after 10 min, so record within that window):
   `.venv/Scripts/python -u simulator/run_live.py --minutes 10`
   then `.venv/Scripts/python scripts/seed_morning.py --profile default`.
3. Sign in as admin. On the first-visit guide press **Skip guide**. On "Try this in 90 seconds" press **Skip**.
4. Wait for **Live feed: connected** and **Under the hood 6/6 live**. No DEMO banner anywhere.
5. Second tab, same window: sign in as a resident (F12 account), Skip the guide.
6. AWS console tabs, ready in us-east-1:
   - IoT Core → MQTT test client, subscribed to `gridguard/cmd/#`
   - CloudWatch → Log groups → `/aws/lambda/gridguard-dev-scheduler` (Live tail)
   - DynamoDB → Tables → `gridguard-dev-alerts` → Explore items
7. `docs/architecture.png` open in an image viewer.
8. Record each scene as its own clip; cut the waits (fault ≈ 1 min, offline ≈ 45 s) in editing.

## Shots

| Time | On screen | What you click | Voice-over (say roughly this) |
|---|---|---|---|
| 0:00–0:15 | Landing page hero: the building and chart, "All at once 83 kW" ↔ "GridGuard 47 kW" | Nothing, slow scroll to the three proof numbers | "At 7 a.m. fifty geysers switch on together. A 50-flat building can peak near 90 kW on a supply sized for 72. Breakers trip, or the society pays for a bigger connection." |
| 0:15–0:30 | `docs/architecture.png`, 5–8 s | — | "GridGuard runs on AWS: geysers talk to IoT Core, Lambda plans the heating, DynamoDB stores it, Cognito and API Gateway protect it, Amplify hosts the app." |
| 0:30–0:55 | Resident tab (F12) | Pick a time ~40 min ahead, **Weekdays**, **Full hot** → **Save**. Show "Hot water ready by …" and the orange heating window | "A resident only says when they need hot water. GridGuard decides when the geyser heats, and shows the window and the energy it needs. No booking, no penalty." |
| 0:55–1:25 | Admin → **Live** tab: building twin, power gauge under 68 kW, load chart | Demo tools → **Water pump ON**. Show the steps ticking, then flash the CloudWatch Live tail line `replan … building_load_change`. Then **Water pump OFF** | "This is the building manager's control room. Each window is a geyser. The building stays under its 68 kW budget. When the water pump starts, GridGuard replans within seconds and the load stays under the line." |
| 1:25–1:50 | Admin → Live: pick **F07** → **Simulate stuck thermostat** | Wait (cut) until the F07 window and the **Geyser health** shield turn red. Flash the DynamoDB `gridguard-dev-alerts` item `F07 / OPEN`. Then **Fix it** → shield green | "If a thermostat sticks, the geyser uses more energy than physics says it should. GridGuard flags it, without switching anything off. The demo starts the fault one minute early; a real one is caught in about 8 to 14 minutes." |
| 1:50–2:15 | Admin → Live | **Cut internet** → wait (cut) for CLOUD OFFLINE, geysers keep heating. **Restore internet** → replan. Flash the IoT MQTT test client showing a new message on `gridguard/cmd/F…` | "If the internet drops, each geyser keeps its saved plan with a safe local limit. When it's back, the cloud checks every plan and sends fresh ones." |
| 2:15–2:40 | Admin → **Insights** tab: Today's impact, then the benchmark chart and table | Scroll slowly; pause on the table and the bill vs peak boxes | "Across 100 simulated mornings, average peak drops from 80.3 to 67.4 kW, 16 % lower than without GridGuard. Zero mornings above the 72 kW supply, against 95 without. Managed flats were on time every morning. The bill stays about the same, because the same water gets heated; the win is the peak the supply must carry. These are modelled numbers, not measured." |
| 2:40–2:50 | Resident tab: header shows only "Flat F12" | Point at the header (no Control room, no other flats) | "Privacy: a resident sees only their own flat. The building figures are assumptions for a simulated building." |
| 2:50–2:55 | Landing page or logo | — | "GridGuard: hot water on time, and a building that stays within its power budget." |

## Numbers you may say (from `results/summary.json`, modelled)

| What | Without GridGuard | Individual timers | GridGuard |
|---|---|---|---|
| Average morning peak | 80.3 kW | 82.2 kW | **67.4 kW** |
| Worst morning peak | 96.3 kW | 100.4 kW | **70.6 kW** |
| Mornings above the 72 kW supply | 95 / 100 | 95 / 100 | **0 / 100** |
| Minutes above the 68 kW budget (avg) | 34.5 | 31.4 | **0.2** |
| On time (all flats) | 76.7 % | 99.1 % | 99.1 % (managed flats 100 %) |
| Energy per morning | 58.7 kWh | 58.7 kWh | 58.5 kWh |

- Peak 16.1 % lower than without GridGuard, 18.0 % lower than timers.
- Fault rule: 0 false alarms; stuck thermostat caught 8.3 min (15 L) / 13.5 min (25 L) after a healthy cycle would end.
- The 1.0 % late under GridGuard are the two opted-out flats (F13, F37) on their own timers.

## Don'ts

- No DEMO DATA banner, no `?demo=` links.
- Don't say "saves money" or "lower bill"; the bill is about the same.
- Don't call the numbers measured or real-building results.
- Don't show the Bedrock summary as AI: it is the fixed template (AI summary is off).
- Don't show passwords, the AWS account ID, keys or `.env`.
- Upload as **Unlisted** on YouTube and open the link in a signed-out browser before submitting.
