# GridGuard

**Hot water on time. A building that stays within its power budget.**

AWS Winter Hacks 2026 · Team Alpha (Shanvi Verma, Manas Mishra) · **Live app:** https://gridguard.amplify.app · **Demo video:** https://youtu.be/WxCjrj9bVeg · **Writeup:** [docs/writeup.md](docs/writeup.md)

In an apartment building, most storage geysers switch on in the same half hour before office and college. For
example, a 50-flat building with a 30 kW base load reaches about 90 kW, but its 100 kVA supply safely gives about 72 kW.
Residents tell GridGuard *when* they need hot water. GridGuard decides *when* each geyser heats, so everyone is
ready on time and the building stays under a 68 kW planning budget (4 kW below the 72 kW ceiling).

> Everything is simulated: 50 virtual geysers and an assumed building. All results are **modelled, not measured**.

## What it does
1. **Smart pre-heat:** a ready-by time becomes heating slots for that flat.
2. **Recurring routines:** daily, weekday, weekend or chosen days (IST).
3. **Dynamic load balancing:** pump or base load changes → capacity recomputed, plan redone in seconds.
4. **Automatic fairness:** earliest deadline first; unavoidable delays rotate between flats. No credits, no penalties.
5. **50-device digital twin:** live state of every flat (heating, queued, paused, idle, override).
6. **Live comparison:** without GridGuard vs individual timers vs GridGuard on identical mornings.
7. **Heating calculator:** tank volume, inlet/target temperature, rated power, loss factor.
8. **Impact metrics:** peak kW, minutes above the limit, ready-on-time %, modelled kWh and cost.
9. **Offline and opt-in:** cached plans run under a safe local budget; opt out/in; "Heat now" never bypasses the budget.
10. **Fault detection:** physics-based energy check → suspected stuck thermostat alert (advisory only).
11. **Admin summary:** three bullets grounded in computed metrics (Amazon Bedrock, number-checked; template fallback).
12. **Privacy and benchmark:** residents see only their own flat; 100 seeded mornings with identical inputs.

## Architecture (AWS, us-east-1, one SAM template)

![GridGuard on AWS: simulated geysers → IoT Core → Lambda (ingest, scheduler, API) → DynamoDB, with EventBridge, API Gateway, Cognito and Amplify](docs/architecture.svg)

- **Ingest:** simulator (50 geysers + building meter) → AWS IoT Core (MQTT) → Lambda (validate, store, fault check, replan trigger) → DynamoDB
- **Plan:** EventBridge (every 5 min) / new request / load jump → Scheduler Lambda → versioned plans in DynamoDB → IoT Core `gridguard/cmd/{flat}`
- **View:** React app on AWS Amplify → API Gateway (Cognito JWT) → API Lambda → DynamoDB (Amazon Bedrock summary is optional and off; a fixed template is used)

Also: Amazon CloudWatch (logs, alert lines), AWS Budgets (spending alert). Template: [infra/template.yaml](infra/template.yaml).
The scheduler is one function ([shared/gridguard_shared/scheduler.py](shared/gridguard_shared/scheduler.py)) used by both the Lambda and the benchmark, so the benchmark measures exactly what runs on AWS.

## Results (modelled: 100 seeded mornings × 50 flats)
| Mode | Avg peak | Worst peak | Mornings above 72 kW | Ready on time |
|---|---|---|---|---|
| Without GridGuard | 80.3 kW | 96.3 kW | 95 / 100 | 76.7 % |
| Individual timers | 82.2 kW | 100.4 kW | 95 / 100 | 99.1 % |
| **GridGuard** | **67.4 kW** | **70.6 kW** | **0 / 100** | **99.1 %** |

Every flat GridGuard schedules was on time on all 100 mornings; the late 0.9 % are the two opted-out flats.
The fault rule raised 0 false alarms. Details and assumptions: [docs/writeup.md](docs/writeup.md), [simulator/model.py](simulator/model.py).

## Run it locally
```bash
# Python 3.11
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt     # mac/Linux: .venv/bin/python
.venv/Scripts/python -m pytest -q                               # all tests, no AWS needed
.venv/Scripts/python simulator/benchmark.py                     # 100 mornings → results/ (≈15 s)
.venv/Scripts/python simulator/run_live.py --dry-run --minutes 3   # live simulator without AWS

# Node 20+
cd frontend && npm ci && npm run dev                            # http://localhost:5173 (mock data without AWS values)
```
Copy `.env.example` → `.env` for local config. Never commit `.env` or `certs/`.

## Repo layout
| Folder | What |
|---|---|
| `shared/gridguard_shared/` | Data contract, heating physics, fault rule, scheduler (used by Lambdas and benchmark) |
| `simulator/` | Building model, 100-morning benchmark, live MQTT simulator |
| `backend/` | Lambdas: ingest, scheduler, API (incl. Bedrock report), Cognito onboarding |
| `frontend/` | React + Vite resident and admin app |
| `infra/` | AWS SAM template and IAM policy |
| `scripts/` | Seed devices / demo requests, upload benchmark metrics |
| `tests/` | pytest with in-memory AWS fakes |

## AI coding tools used
- **Claude Code** (Anthropic): code, tests, infrastructure template and documentation, reviewed and run by the team.
- **Claude** (Anthropic): design previews and help with editing the demo video.
- **ElevenLabs:** AI voice-over in the demo video (free plan).

## Third-party software
Python: boto3 and AWS IoT Device SDK v2 (`awsiotsdk`), Apache-2.0; pytest, MIT. Frontend: React, Recharts and
Vite, MIT; AWS Amplify JS, Apache-2.0. Fonts: Instrument Serif, Geist, Geist Mono (SIL Open Font License).

## License
MIT ([LICENSE](LICENSE))
