# CLAUDE.md — GridGuard shared handoff (Team Alpha `4GV9E4`)

> Read this whole file after every `git pull`. Then read the latest **Handoff Log** entry.
> Source of truth for scope: `GridGuard_Final_Build_Playbook.pdf` (16 slides). **Build exactly the playbook — nothing added, nothing removed.**

## Project
**GridGuard: hot water on time, and a building that stays within its power budget.**
- Event: AWS Winter Hacks (WeMakeDevs × AWS Builder Center), Dec 17–20, 2026.
- Customer: residential society / apartment management. End user: residents.
- What we sell: coordinated pre-heating, comfort and building-level demand control. **Not a booking or penalty app.**
- Residents specify *when* hot water is needed; GridGuard chooses *when to energize* each geyser.
- Team: **Shanvi Verma** (leader: AWS infra, IAM/security, IoT Core, ingest Lambda, DynamoDB, API Gateway, React + Amplify UI, Bedrock report + template fallback, deployment) · **Manas Mishra** (Python 50-flat simulator, heating physics, greedy deadline-aware scheduler, fault detection logic, 100 seeded mornings benchmark).

## Scope boundary (locked)
- **50 simulated flats**, individual **storage geysers**. Hostels/PGs/hotels = future markets (not built).
- **68 kW planning budget** (4 kW headroom) · **72 kW simulation ceiling** (100 kVA × 0.9 PF × 0.8). Example unmanaged peak 90 kW (30 kW base + 30 × 2 kW).
- All building figures are assumptions, not measured site data.

### P0: build these (12 work packages)
1. Smart pre-heat: ready-by time → computed heating slots
2. Recurring routine: daily, weekday, weekend or selected-day presets
3. Dynamic load balancing: recompute capacity when pump/base load changes
4. Automatic fairness: deadline-first; rotate unavoidable delays; **no credits**
5. 50-device digital twin: heating, queued, paused, idle, override states
6. Live comparison: unmanaged vs individual timers vs GridGuard
7. Heating calculator: tank volume, inlet/target temp, rated power, loss factor
8. Impact metrics: peak kW, minutes above limit, ready-on-time %, modelled kWh and cost
9. Offline & opt-in: cached schedule, safe local budget, opt-in, capacity-aware override
10. Fault detection: physics-informed energy anomaly → suspected stuck thermostat alert
11. Bedrock report: admin summary grounded in computed metrics; template fallback
12. Privacy + benchmark: role-based access; 100 seeded mornings, identical baseline inputs

### Only after P0 works end-to-end (freeze P0 by end of Dec 19)
P1: predictive overload (heuristic label), urgent hot water (never bypass budget), cold-wave adjustment (labelled approximate). P2: Quick Warm / Full Hot, vacation mode. Later: shared bathroom batching.
**Removed (never build):** user credits, rewards, penalties, compulsory booking, fixed 10/20-min cycles, unrestricted overrides.

## Physics & scheduler (editable assumptions, slides 06–08, 11)
- `P_available = max(0, 68 − P_base − P_pump − P_other)` kW. Schedule only within headroom.
- `t = (m × 4.186 × ΔT / P) × 1.25` (P in kW → t in s; m ≈ litres). 2 kW, 12→55 °C: 15 L ≈ 28 min, 25 L ≈ 47 min.
- Scheduler: 5-min timestep; 90-min lookback; latest feasible slot ends 5 min before deadline; per bucket forecast base + scheduled geysers ≤ 68 kW; EDF then prior delay debt; adapt by deferring unstarted slots / pausing eligible heating; 15-min plan lock except safety events; **max two heating segments**; infeasible → earliest ETA.
- Fault rule: flag if cycle energy > 1.3 × **modelled** energy (m × c × ΔT / 3600 × 1.25 loss factor, at the flat's requested target) **and** kW ≥ 0.9 × rated (≥1.8 kW for 2 kW). At 12→55 °C: 15 L threshold ≈ 1.22 kWh, 25 L ≈ 2.03 kWh. Rule-based, not ML. See Decision D1.
- Offline: continue only valid cached schedules with conservative local limits; invalid cache → defer unplanned heating; on reconnect reject stale commands, reconcile, replan.
- Bedrock: metrics JSON → Bedrock → number validation → 3 short admin bullets; only supported figures; invalid/unavailable → deterministic template; model ID configurable. Bedrock never controls geysers.

## Strict rules
1. **Never commit secrets.** `.env`, keys, certs are gitignored. Run `git status` before every commit. Credentials only in local `.env` / `aws configure`.
2. **Time: store UTC, display IST.** All timestamps are ISO-8601 UTC ending in `Z`. Convert to IST (UTC+05:30) only in the UI.
3. **Stick to P0 scope** above. No P1/P2 until the full pipeline + demo works.
4. **Do not change the data contract alone.** Edit `shared/gridguard_shared/contract.py` + this file together and log it in the Handoff Log.
5. **Fresh work only.** Small, frequent, honest commits during Dec 17–20 (judges check that history matches event dates).
6. Least-privilege IAM/IoT policies, Cognito roles, API throttling, budget alerts.
7. Don't call a feature done until its acceptance check passes (slide 15).
8. Credit any third-party code/library we did not write (licence must allow use).
9. **Every new install/requirement goes into "Setup & requirements" below** (tools table, `requirements-dev.txt`, and the change log), in the same commit that needs it.

## Setup & requirements (both members: run at the start of your slot)
> **Claude, at session start:** compare this list with the machine (`python --version`, `node --version`, `aws --version`, `sam --version`, `.venv` exists, `.env` exists). Tell the user what is missing and give the install commands **before** any other work. Check the change log for anything added since the user's last slot.

### Tools
| Tool | Version | Windows | macOS | Linux | Why |
|---|---|---|---|---|---|
| Git | any recent | `winget install Git.Git` | `brew install git` | `sudo apt install git` | repo |
| Python | **3.11** (matches Lambda runtime) | `winget install Python.Python.3.11` | `brew install python@3.11` | `sudo apt install python3.11 python3.11-venv` | simulator, Lambdas, tests |
| Node.js | 20+ (LTS) | `winget install OpenJS.NodeJS.LTS` | `brew install node` | nodesource / `nvm install --lts` | React frontend (Day 3) |
| AWS CLI v2 | 2.x | `winget install Amazon.AWSCLI` | `brew install awscli` | [AWS installer](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) | deploy, IoT certs, DynamoDB checks |
| AWS SAM CLI | 1.x | `winget install Amazon.SAM-CLI` | `brew install aws-sam-cli` | [SAM installer](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) | build/deploy `infra/template.yaml` |

Restart the terminal after installing, then check with `aws --version` and `sam --version`.
**Windows tip:** restart VS Code itself, not just the terminal, or Claude's shell won't find `aws`/`sam` (old PATH). Per-user AWS CLI path: `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2\`; SAM: `C:\Program Files\Amazon\AWSSAMCLI\bin\`. Optional: `SAM_CLI_TELEMETRY=0`.
**Verify infra without keys:** `cd infra && sam validate --lint && sam build` (both must succeed).

### Python environment (repo root)
```bash
python -m venv .venv
# Windows:  .venv/Scripts/python -m pip install -r requirements-dev.txt
# mac/Linux: .venv/bin/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest -q        # mac/Linux: .venv/bin/python -m pytest -q  → all tests must pass
```
Packages (`requirements-dev.txt`): `pytest` (tests), `boto3` (AWS SDK), `awsiotsdk` (simulator MQTT to IoT Core).

### Local config (never committed)
- `cp .env.example .env`, then fill in values locally. `.env` is gitignored.
- AWS credentials: `aws configure --profile gridguard` (region `us-east-1`). Check: `aws sts get-caller-identity --profile gridguard`.
- IoT certificates go in `certs/` (gitignored). Share them privately only, never in Git or chat.
- Full first-deploy steps: [docs/aws-keys-checklist.md](docs/aws-keys-checklist.md).

### Change log (newest first; record every new requirement here)
- 2026-12-17 (Shanvi): AWS CLI 2.44.2 + SAM CLI 1.175.0 installed and verified on Shanvi's machine; `sam validate --lint` and `sam build` pass.
- 2026-12-17 (Shanvi): initial list: Git, Python 3.11, Node 20+, AWS CLI v2, AWS SAM CLI; `requirements-dev.txt` (pytest, boto3, awsiotsdk); `.env` from `.env.example`; AWS profile `gridguard`.

## Data contract (slide 10, minimum fields, no extras)
Code: [shared/gridguard_shared/contract.py](shared/gridguard_shared/contract.py)

| Object | Fields | Owner |
|---|---|---|
| Device | `flat_id, tank_l, rated_kw, mode, plan_version` | Manas |
| Telemetry | `timestamp, flat_id, kw, state, energy_kwh, source` | Both |
| Request | `request_id, flat_id, ready_by, target_c, repeat_days, priority` | Both |
| Plan | `flat_id, start, end, version, valid_until, status` | Manas |
| Metrics | `scenario_id, mode, peak_kw, over_limit_min, on_time_pct, kwh` | Manas |
| API / auth | `POST /requests` · `GET /my-plan` · `GET /metrics` · `POST /demo` (admin) | Shanvi |

Agreed value sets: `flat_id` F01–F50 · Device.mode `managed|opt_out` · state `heating|queued|paused|idle|override` · source `simulator|device` · priority `normal|urgent` · repeat_days ⊆ `mon..sun` (empty = one-off) · Plan.status `scheduled|active|done|cancelled|infeasible` · Metrics.mode `unmanaged|timer|gridguard`.
Telemetry `energy_kwh` = energy used in the **current heating cycle** (resets each cycle).

**Agreed addition, Alert (Decision D2):** `flat_id, type, status, opened_at, last_seen, energy_kwh, threshold_kwh, kw, message, resolved_at`. type `suspected_stuck_thermostat`, status `open|resolved`.

**MQTT topics:** simulator publishes `gridguard/telemetry/{flat_id}`; commands go to `gridguard/cmd/{flat_id}`. Simulator client IDs must start with `gridguard-sim-`.
**DynamoDB:** `gridguard-dev-{devices|telemetry|requests|plans|metrics|alerts}`. Keys: devices `flat_id` · telemetry `flat_id`+`timestamp` (TTL `expires_at`) · requests `flat_id`+`request_id` · plans `flat_id`+`plan_key` (`{version:08d}#{start}`) · metrics `scenario_id`+`mode` · alerts `flat_id`+`alert_key` (`OPEN` = active, else `opened_at` for history, TTL `expires_at` 30 days).

## Repo layout
```
shared/gridguard_shared/  contract.py, physics.py, fault.py (deployed as a Lambda layer)
simulator/                Manas: 50-flat simulator + benchmark
backend/ingest/           Shanvi: ingest Lambda (IoT → DynamoDB + fault eval + alert lifecycle)
backend/scheduler/        Manas logic / Shanvi Lambda wiring (Day 2)
backend/api/              Shanvi: API Lambda + Bedrock report (Day 2–3)
frontend/                 Shanvi: React + Amplify resident/admin UI (Day 3)
infra/                    SAM template + IAM/IoT policies
docs/                     checklists
tests/                    pytest (run: .venv/Scripts/python -m pytest -q)
```

## Hackathon rules (verified on wemakedevs.org/aws/winter + /rules, Dec 17, 2026)
- Clock starts **Thu Dec 17, 8:00 AM IST**. Form **closes midnight IST Sun Dec 20**. The site gives no separate "submissions open" time.
- Submit: **public GitHub repo** + **YouTube video under 3 min** (public/unlisted, check the link in a signed-out browser) + **short writeup** (problem, build, where AWS fits, **list of AI coding tools used**).
- **Must use AWS and show it working in the video.** Naming it in the writeup alone does not count. Features that appear only in the writeup do not count. No live demo.
- Old projects are disqualified; **repo history must match event dates**. Copying = whole-team DQ.
- Each member registers with their **own** account; Builder Center student verification (SheerID) is mandatory, can be done after submitting. 18+, university students in India. One submission per team.
- Judging: idea & impact · built on AWS · design & usability · execution (working > polished) · demo video.

## Decisions (agreed 2026-12-17; the playbook did not specify these)
**D1: Fault threshold is relative to the physics model, not to fixed 12→55 °C numbers.**
- Problem: the playbook's literal rule (1.3 × m·c·ΔT/3600 at 12→55 °C ≈ 0.98 kWh for 15 L) leaves a normal cycle (1.25 loss factor → 0.94 kWh) only 4% margin, and **false-alarms on every normal cycle** with a 60 °C target (1.05 kWh) or an 8 °C inlet (1.02 kWh).
- Fix: `threshold = 1.3 × (m·c·ΔT/3600 × loss_factor)` using the flat's requested `target_c` (max over its requests; 55 °C if none). Code: `shared/gridguard_shared/fault.py`.
- Proven by `tests/test_fault.py`: **zero false alarms** for tanks 10–50 L, 1.5–3 kW, every target 30–60 °C, real inlet down to 5 °C colder than configured. A stuck thermostat is caught **8.4 min (15 L) / 14.1 min (25 L)** after a normal cycle would end, i.e. 2–3 telemetry samples.
- Known limit (documented in tests): real inlet ≥6 °C colder than configured **and** target ≤41 °C can false-alarm. The P1 cold-wave adjustment removes it by passing the real inlet estimate as `inlet_c`.
- Manas: run the 100 seeded mornings through `evaluate_stuck_thermostat` and report the false-positive count (target 0) and detection latency in the results CSV. That gives the writeup measured numbers.

**D2: Fault alerts live in DynamoDB `alerts` and are served to the admin.**
- The ingest Lambda opens **one alert per fault episode** (conditional put on `alert_key=OPEN`, so retries and repeats can't duplicate it), updates it while the fault continues, and **auto-resolves** it when the geyser reports `idle` (moved to history, 30-day TTL). Also logged as `GRIDGUARD_ALERT` in CloudWatch.
- Served through the existing admin endpoint **`GET /metrics`** as `{ metrics, open_alerts }`. No new endpoint. Admin UI shows a warning banner per flat. The Bedrock report may cite the open-alert count (a computed figure, so it stays grounded).
- Alerts never switch geysers off. Detection is advisory only (playbook: rule-based, not certified protection).

## Handoff Log
<!-- Newest first. Template:
### YYYY-MM-DD HH:MM IST — Name → Name
- Done:
- In progress:
- Blocked / needs from other:
- Next:
-->
### 2026-12-17 — Shanvi (Day 1, morning slot) → Manas
- Done: repo foundation (`.gitignore`, `.env.example`, this file), data contract + validators, playbook physics + fault rule (`shared/`), ingest Lambda with alert lifecycle + tests (111 passing), SAM template (IoT rule, ingest Lambda, 6 DynamoDB tables, simulator IoT policy, budget alert), deployer IAM policy. Decisions D1 (fault threshold) and D2 (alerts) recorded above.
- Blocked: AWS keys. Using Manas's IAM user `gridguard-dev` (us-east-1) for now. Manas: attach `infra/policies/gridguard-dev-deployer.json` (replace `ACCOUNT_ID`) and send keys to Shanvi privately, **never in Git or chat logs**.
- For Manas: first do CLAUDE.md "Setup & requirements" (install tools + `.venv`). Then: the simulator must publish Telemetry exactly per the contract to `gridguard/telemetry/{flat_id}`. `energy_kwh` is per-cycle. Please review `physics.py` / `fault.py`, which you own, and Decision D1. Your simulator's normal cycle energy must follow the same loss factor (`LOSS_FACTOR`, default 1.25). Report the false-positive count from the 100 runs.
- Next (Shanvi): follow `docs/aws-keys-checklist.md` as soon as keys arrive. Day-1 exit gate: telemetry stored + baseline graph.
