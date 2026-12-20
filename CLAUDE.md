# CLAUDE.md — GridGuard shared handoff (Team Alpha `4GV9E4`)

> **🔴 FIRST THING EVERY SLOT, before anything else: run `git pull`.** Claude: do it yourself at the start of every session, without being asked. Then read this whole file and the latest **Handoff Log** entry.
> At the end of every slot: tests green → commit → `git push`, so the other person's `git pull` gets your work.
> Source of truth for scope: `GridGuard_Final_Build_Playbook.pdf` (16 slides). **Build exactly the playbook — nothing added, nothing removed.**

## Project
**GridGuard: hot water on time, and a building that stays within its power budget.**
- Event: AWS Winter Hacks (WeMakeDevs × AWS Builder Center), Dec 17–20, 2026.
- Customer: residential society / apartment management. End user: residents.
- What we sell: coordinated pre-heating, comfort and building-level demand control. **Not a booking or penalty app.**
- Residents specify *when* hot water is needed; GridGuard chooses *when to energize* each geyser.
- Team: **Shanvi Verma** (leader) · **Manas Mishra**. The playbook's ownership split (Shanvi: AWS/UI/Bedrock/deploy; Manas: simulator/physics/scheduler/fault/benchmark) records who answers for what in the writeup.
- **How we actually work: by time slot, not by feature.** Shanvi works mornings/afternoons, Manas works nights. Whoever is on slot picks up the **next open feature in the Feature tracker** below, whatever it is. Each slot: start with `git pull` + read this file + the latest Handoff Log entry; end with tests green, commit, push, and a new Handoff Log entry.

## Feature tracker (work feature by feature, not person by person)
Whoever is on slot takes the **first feature that is not ✅**, finishes it (code → AWS → acceptance check), ticks it, commits, pushes (diff shown to Shanvi first) and writes a Handoff Log line.
Legend: **Code** = built + pytest green locally · **AWS** = running in our AWS account (us-east-1) · **Accept** = playbook slide 15 check passed on AWS · ◐ = partly checked (see the newest Handoff Log entry).
Hard deadline: form closes **Sun Dec 20, midnight IST**; submit by **Dec 20, 21:00**. P0 freeze: **Dec 19, midnight**.

| # | Feature | Code | AWS | Accept | What "done" means |
|---|---|---|---|---|---|
| A | AWS foundation: one SAM stack (6 tables, ingest/scheduler/API Lambdas, IoT rules, Cognito, HTTP API, budget) | ✅ | ✅ | ✅ | changeset reviewed by Shanvi → stack CREATE_COMPLETE |
| B | Live pipeline: `simulator/run_live.py` → IoT Core → ingest Lambda → DynamoDB | ✅ | ✅ | ✅ | 50 flats + building visible in `telemetry` within 1 min |
| 5 | 50-device digital twin | ✅ | ✅ | ✅ | admin tower shows live states for all 50 |
| 1 | Smart pre-heat (ready-by → slots) | ✅ | ✅ | ✅ | request → plan + command on `gridguard/cmd/F07` within 10 s |
| 2 | Recurring routines (presets) | ✅ | ✅ | ✅ | weekday routine plans the next IST weekday |
| 3 | Dynamic load balancing | ✅ | ✅ | ✅ | pump ON → replan in seconds, load stays ≤ 68 kW |
| 4 | Automatic fairness (EDF + rotation, no credits) | ✅ | ✅ | ✅ | infeasible flat gets ETA; delays rotate in benchmark |
| 10 | Fault detection | ✅ | ✅ | ✅ | inject fault → one open alert in admin view; clears on idle |
| 9 | Offline & opt-in & capacity-aware override | ✅ | ✅ | ✅ | disconnect → cached plan runs; reconnect → replan; opt-out/in works; Heat now respects budget |
| 6 | Live comparison (3 modes) | ✅ | ✅ | ✅ | benchmark uploaded; admin chart shows 3 modes |
| 8 | Impact metrics (peak, min above limit, on-time, kWh, cost) | ✅ | ✅ | ✅ | same as 6, with ₹ at the scenario tariff |
| 12 | Privacy + 100-morning benchmark | ✅ | ✅ | ✅ | resident token can't read another flat (403); 100 mornings uploaded |
| 7 | Heating calculator (editable) | ✅ | ✅ | ✅ | on the live site |
| L | Login + onboarding (D5, revised) | ✅ | ✅ | ✅ | sign up → code → straight into own flat's resident view; admin can switch to "Resident view" of any flat |
| 11 | Bedrock report + template fallback | ✅ | ✅ | ◐ | template works now; Bedrock only if the support case unblocks it (optional) |
| H | Amplify Hosting live link (no DEMO banner) | ✅ | ✅ | ✅ | `main.<id>.amplifyapp.com` shows live data |
| P2 | Quick Warm / Full Hot + vacation mode | ✅ | ✅ | ✅ | Heat now + request form offer Quick warm 40 °C / Full hot 55 °C · "Going away?" card: no heating until the return date, routines resume. See D9 |
| V | Video ≤ 2:55 (script below) | ✅ | — | ✅ | https://youtu.be/WxCjrj9bVeg (uploaded by Shanvi; opens signed-out, checked Dec 20) |
| W | Writeup + README | ✅ final (`docs/writeup.md`) | — | ✅ | submitted on the form Dec 20; video link filled in writeup, short writeup and README |
| P1 | Predictive overload / urgent hot water / cold-wave | ✅ | ✅ | ✅ | Started Dec 18 on Shanvi's call (all P0 accepted on AWS). Urgent "Heat now" first in line, never over 68 kW · Cold wave button → longer heat-ups start earlier · "Overload risk in ~N min (heuristic)" line on admin. See D8 |
| UI | Premium SaaS look (Shanvi's UI v2 brief + her feedback) | ✅ | ✅ | ✅ | Live check Dec 19 00:51–01:01 IST (simulator + 30 seeded requests): 6/6 live, 20 geysers at 63–68 kW, pump ON → replan in 6 s and 66.8–67.5 kW, F07 stuck thermostat → alert in ~73 s, Fix it → resolved, Today's impact filled (peak 67.2 kW, 0 min over budget) |

**AWS working rules (Shanvi's, binding for every session):** one shared AWS account (Shanvi's, us-east-1). Each member uses **their own IAM user** in it as the CLI `default` profile (Shanvi: `shanvi`; Manas: the IAM user Shanvi created for him). If the session/keys expire, ask the person on slot to run `aws login` (or `aws configure`). Free plan only, never suggest upgrades or touch billing. **Standing approval (Shanvi, Dec 17):** routine commands need **no per-command approval**: `git pull/commit/push` (no force), tests, `sam build`/`sam deploy` (still show the changeset list in chat before executing it), read-only `aws` commands, `scripts/*.py`, and simulator runs ≤ 10 min. Just say in one line what you ran and its cost note. Still **ask first** for: anything that deletes/destroys/overwrites, anything that costs money, a brand-new AWS service, or a simulator run longer than 10 min. `.claude/settings.json` (committed) allows these commands without prompts and blocks delete/force-push. Call `aws`/`sam` by name, not by full path, so the allow rules match. Never print or commit credentials. Names start with `gridguard-`. Never delete/destroy/overwrite anything in AWS or git (no `delete-*`, no force push) without a separate explicit ask. No EC2/NAT/RDS/Bedrock or Marketplace subscriptions/provisioned capacity; DynamoDB on-demand; Lambda memory ≤ 256 MB; ≤ 50 IoT things. Don't leave the simulator running unattended (updates every 20 s ≈ 220k messages and Lambda calls a day); live runs are 10 min max unless Shanvi asks. The simulator's demo fault fast-forward (on by default) starts an injected fault 1 min short of the alert threshold; the admin UI labels it.

**Standing approval EXTENDED (Shanvi, Dec 18, 18:00 IST, overrides "ask first" above for Manas's slots):** Shanvi says yes to everything needed to finish the work. Do it without waiting for her: `sam build` + `sam deploy` (execute the changeset straight away, just list it in chat), simulator runs ≤ 10 min (stop it after; Shanvi is not running one at night), `scripts/*.py`, demo seeding, deleting **test data items only** (seeded/test rows in `gridguard-dev-requests`, test plans), git commit + push to `main` (show the diff summary in chat, no need to wait). If a local safety rule blocks a command, give Manas the exact command to run himself instead of working around it. **Hard stops that still apply (Shanvi's own Day-1 rules):** nothing that costs money (no Bedrock/Marketplace subscription, no paid tier, no EC2/NAT/RDS, no provisioned capacity), never delete or replace AWS **resources** (stack, tables, Lambdas, IoT things/certs, Cognito pool or users, Amplify app), never force-push or rewrite git history, never print or commit secrets, simulator never longer than 10 min.

**Video (≤ 3:00, AWS visible, never the DEMO banner)**
0:00 problem (morning peak ≈ 90 kW vs a 72 kW supply) · 0:15 what GridGuard does + AWS architecture (5 s) · 0:30 resident sets ready-by → plan + ETA · 0:55 admin control room: building lights up under the 68 kW line; pump ON → replan in seconds (flash IoT Core test client / CloudWatch log) · 1:25 inject fault → alert (flash DynamoDB alerts item) · 1:50 disconnect → cached schedule, reconnect → replan · 2:15 100-morning comparison + Bedrock summary (numbers verified) · 2:40 privacy (resident sees only own flat) + "modelled, not measured" · 2:50 close.

**Writeup (short)**
Problem · what we built (12 P0 features in one line each) · how it works (scheduler rules, physics, fault rule D1) · where AWS fits (table: IoT Core, Lambda, DynamoDB, API Gateway, Cognito, EventBridge, Bedrock, Amplify, CloudWatch, Budgets, SAM) · results (benchmark table, honestly labelled modelled) · limits + next steps · **AI coding tools used: Claude Code** · team.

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

### Frontend (Node)
```bash
cd frontend && npm ci          # installs exact versions from package-lock.json
npm run dev                    # http://localhost:5173 (mock mode + yellow DEMO DATA banner until AWS values are in .env)
```
Packages (`frontend/package.json`): react, react-dom, recharts (charts), aws-amplify (Cognito login), vite + @vitejs/plugin-react (build).
If `npm` crashes with "Exit handler never called" (OneDrive file locks), just run the same command again.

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
- AWS credentials: your own IAM user in the shared account as the **default** profile: `aws login` (or `aws configure`, region `us-east-1`). Check: `aws sts get-caller-identity` → must show your own IAM user. Scripts use `--profile default`.
- IoT certificates go in `certs/` (gitignored): `sim.cert.pem`, `sim.private.key`, `AmazonRootCA1.pem`. Shanvi shares them privately (WhatsApp DM / zip), never in Git or chat. Never create a second simulator certificate without asking.
- `.env` IoT lines (not secrets): `IOT_ENDPOINT=a3gs21txe4v464-ats.iot.us-east-1.amazonaws.com`, `IOT_CLIENT_ID=gridguard-sim-01` (Manas: use `gridguard-sim-02`), `IOT_CERT_PATH=./certs/sim.cert.pem`, `IOT_PRIVATE_KEY_PATH=./certs/sim.private.key`, `IOT_ROOT_CA_PATH=./certs/AmazonRootCA1.pem`.
- **Only one simulator at a time.** Two running simulators would fight over the same 50 flats. Before starting one, ask the other member.
- Live AWS values (public, already in the website): API `https://0yq7hjzzi7.execute-api.us-east-1.amazonaws.com` · Cognito pool `us-east-1_l1gWHfqY0` · client `7egikerdcb2d5lia9hkuc4mqrb` · site https://gridguard.amplify.app · stack `gridguard-dev`.
- Full first-deploy steps: [docs/aws-keys-checklist.md](docs/aws-keys-checklist.md).

### Change log (newest first; record every new requirement here)
- 2026-12-18 17:50 (Shanvi): no new installs. Local `.env` must have the three `VITE_*` AWS values filled (see Local config) or the local site falls back to demo data. Frontend checks per slot: `npm run lint` + `npm run build`.
- 2026-12-18 (Shanvi, branch `ui-premium-polish`): frontend dev-only lint: `cd frontend && npm ci && npm run lint` (eslint 9 + react-hooks/react-refresh plugins, `frontend/eslint.config.js`). New `scripts/export_ui_data.py` writes `frontend/src/data/sim.json` (every simulated figure the website shows, from the model); run it after `simulator/benchmark.py`. No new Python packages.
- 2026-12-17 night (Shanvi): no new installs. Manas now works in Shanvi's AWS account with his own IAM user (default profile). Simulator updates every 20 s; `scripts/seed_morning.py` added (boto3, already in requirements).
- 2026-12-17 (Shanvi): no new installs. New Lambda `gridguard-dev-onboarding` (Cognito Post Confirmation trigger, 128 MB) needs a `sam deploy`. Root `package.json` is only a hosting shim for Amplify (builds `frontend/`).
- 2026-12-17 (Shanvi): no new installs. Frontend loads fonts (Instrument Serif, Geist, Geist Mono) from Google Fonts at runtime (OFL licence, credited in `frontend/README.md`). Benchmark: `.venv/Scripts/python simulator/benchmark.py` (≈15 s, writes gitignored `results/`).
- 2026-12-17 (Shanvi): frontend Node deps (`cd frontend && npm ci`): react 19, recharts 3, aws-amplify 6, vite 8. New env var `VITE_USE_MOCK` in `.env.example`.
- 2026-12-17 (Shanvi): AWS CLI 2.44.2 + SAM CLI 1.175.0 installed and verified on Shanvi's machine; `sam validate --lint` and `sam build` pass.
- 2026-12-17 (Shanvi): initial list: Git, Python 3.11, Node 20+, AWS CLI v2, AWS SAM CLI; `requirements-dev.txt` (pytest, boto3, awsiotsdk); `.env` from `.env.example`; AWS profile `gridguard`.

## Data contract (slide 10, minimum fields, no extras)
Code: [shared/gridguard_shared/contract.py](shared/gridguard_shared/contract.py)

| Object | Fields | Owner |
|---|---|---|
| Device | `flat_id, tank_l, rated_kw, mode, plan_version` (+ optional `away_until`, D9) | Manas |
| Telemetry | `timestamp, flat_id, kw, state, energy_kwh, source` | Both |
| Request | `request_id, flat_id, ready_by, target_c, repeat_days, priority` | Both |
| Plan | `flat_id, start, end, version, valid_until, status` | Manas |
| Metrics | `scenario_id, mode, peak_kw, over_limit_min, on_time_pct, kwh` | Manas |
| API / auth | `POST /requests` · `GET /my-plan` · `GET /metrics` · `POST /demo` (admin) | Shanvi |

Agreed value sets: `flat_id` F01–F50 · Device.mode `managed|opt_out` · state `heating|queued|paused|idle|override` · source `simulator|device` · priority `normal|urgent` · repeat_days ⊆ `mon..sun` (empty = one-off) · Plan.status `scheduled|active|done|cancelled|infeasible` · Metrics.mode `unmanaged|timer|gridguard`.
Telemetry `energy_kwh` = energy used in the **current heating cycle** (resets each cycle).

**Agreed addition, Alert (Decision D2):** `flat_id, type, status, opened_at, last_seen, energy_kwh, threshold_kwh, kw, message, resolved_at`. type `suspected_stuck_thermostat`, status `open|resolved`.

**Agreed addition, BuildingLoad (Decision D3):** `timestamp, base_kw, pump_kw, other_kw, source`, plus optional `inlet_c` (D8). Stored in Telemetry under `flat_id = "BUILDING"`.

**MQTT topics** (simulator client IDs must start with `gridguard-sim-`):
| Topic | Direction | Payload |
|---|---|---|
| `gridguard/telemetry/{flat_id}` | simulator → cloud | Telemetry |
| `gridguard/building` | simulator → cloud | BuildingLoad (publish every step **and** immediately when the pump switches) |
| `gridguard/cmd/{flat_id}` | cloud → simulator | `{flat_id, version, valid_until, issued_at, mode, segments:[{start,end,status}]}` (`mode` = D6): cache it; reject a version lower than the one held (stale command); heat only inside segments; after `valid_until` with no newer plan, defer unplanned heating (playbook slide 09) |
| `gridguard/demo` | cloud → simulator | `{action, issued_at, flat_id?}`; actions `pump_on, pump_off, inject_fault, clear_fault, cloud_disconnect, cloud_reconnect, cold_wave_on, cold_wave_off` (D8) (`replan` is handled in the cloud) |

**API** (HTTP API + Cognito ID token in `Authorization`; groups `admin` / `resident`, residents carry `custom:flat_id`):
| Route | Who | Returns |
|---|---|---|
| `POST /requests` `{ready_by, target_c, repeat_days, priority?, flat_id?}` | resident (own flat) · admin (any) | 201 `{request}`; triggers replan. 400 invalid, 403 other flat, 409 opted out, 429 >5 active |
| `POST /requests/remove` `{request_id, flat_id?}` | resident (own flat) · admin (any) | 200 `{removed}`; deletes one saved time (one-off or routine) and replans, so its plan is cancelled. 400 no id, 403 other flat, 404 not found |
| `GET /my-plan[?flat_id=]` | resident (own) · admin | `{device, plan{version, segments, ready_at, infeasible, eta, valid_until}, requests, status, alert, heating_estimate}` |
| `GET /metrics[?report=1]` | everyone: `{limits, building, benchmark}` · admin adds `{open_alerts, twin[50], load_trace}` and `report` | benchmark = per-mode averages + `peak_reduction_vs_*_pct` |
| `POST /demo` `{action, flat_id?}` | admin | 202; publishes to `gridguard/demo` (or replans; `cloud_reconnect` also replans) |
| `POST /my-device` `{mode, flat_id?}` (D6) | resident (own) · admin | 200 `{mode, changed, plan_version}`; bumps plan_version, sends `cmd` with the mode, replans |
| `POST /my-device` `{away_until: ISO\|null, flat_id?}` (D9) | resident (own) · admin | 200 `{away_until, mode}`; vacation mode on/off (≤ 30 days), replans. One-off requests while away → 409 |
| `GET /residents` · `POST /residents` `{username, action: approve\|reject\|reset_password, flat_id?}` (D5) | admin | pending sign-ups + approved residents (never passwords); approve sets `custom:flat_id` + group `resident` |
`repeat_days` are **IST weekdays**. `ready_by` = next occurrence (UTC). Infeasible plan = segment with status `infeasible`; its `end` is the ETA.

**Scheduler core:** `shared/gridguard_shared/scheduler.py` → `plan_building(SchedulerInput) -> {flat_id: [Segment]}` (max 2 segments, changed flats only; a flat whose requests are gone gets its remaining segments back as `cancelled`). Called by the Scheduler Lambda (EventBridge every 5 min, new request, building-load jump, admin replan) **and** by `simulator/benchmark.py`, so both run the same code. First version written Dec 17 in Shanvi's session (owner still Manas, see Handoff Log). Optional inputs used by the benchmark only: `forecast_kw`, `delay_debt`, `inlet_c`.
**DynamoDB:** `gridguard-dev-{devices|telemetry|requests|plans|metrics|alerts}`. Keys: devices `flat_id` · telemetry `flat_id`+`timestamp` (TTL `expires_at`) · requests `flat_id`+`request_id` · plans `flat_id`+`plan_key` (`{version:08d}#{start}`) · metrics `scenario_id`+`mode` · alerts `flat_id`+`alert_key` (`OPEN` = active, else `opened_at` for history, TTL `expires_at` 30 days).

## Repo layout
```
shared/gridguard_shared/  contract, physics, fault (D1), scheduler interface (Manas), aws helpers (Lambda layer)
simulator/                Manas: model.py (physics + 3 modes), benchmark.py (100 mornings), devices.json (fleet),
                          run_live.py (live MQTT runner: telemetry/building, cmd cache, demo actions, offline local budget)
backend/ingest/           Shanvi: ingest Lambda (telemetry + building load → DynamoDB, fault alerts, replan trigger)
backend/scheduler/        Shanvi: scheduler Lambda wiring (versioning, plans, IoT commands)
backend/api/              Shanvi: API Lambda, metrics view, Bedrock report (unit-aware number validation)
backend/onboarding/       Cognito Post Confirmation trigger (D5 revised: auto-assign the chosen flat)
frontend/                 Shanvi: React + Vite resident/admin UI (Amplify Hosting via amplify.yml)
infra/                    SAM template (everything) + deployer IAM policy
scripts/                  seed_devices.py (fleet → DynamoDB), upload_metrics.py (benchmark → DynamoDB), seed_morning.py (demo: 30 ready-by requests + one replan),
                          export_ui_data.py (model → frontend/src/data/sim.json for the landing page)
docs/                     deploy checklist
tests/                    pytest + in-memory AWS fakes (run: .venv/Scripts/python -m pytest -q)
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

**D3: Building-level load is published as its own message.**
- Playbook slide 07 needs P_base, P_pump and P_other, and slide 03 #03 needs "recompute capacity when pump or base load changes". Slide 10 had no object for it, so we added `BuildingLoad` (topic `gridguard/building`).
- The ingest Lambda stores it and **triggers an immediate replan** when the pump changes by ≥0.5 kW or the uncontrolled load by ≥2 kW (otherwise the 5-min EventBridge tick replans). That gives the demo moment "pump ON → capacity adjusts" within seconds. `reason="building_load_change"` is the safety event that may break the 15-min plan lock.

**D4: Bedrock report validation is unit-aware.**
- A number followed by %, kW, kWh, min or INR must match a fact with that unit. Words such as "save", "bill" or "money" are rejected unless a tariff is configured. Reason: a test showed "saved 40%" passing a numbers-only check because 40 happened to be the average kWh. Covered by `tests/test_api.py`.

**D5 (revised Dec 17 by Shanvi): residents sign up themselves and get their flat at once; no approval step.**
- Why: the approval step slowed reviews and the demo video. Now: sign up (name, email, flat, password) → email code → Cognito Post Confirmation trigger (`backend/onboarding/post_confirmation.py`) sets `custom:flat_id` = chosen flat and adds group `resident` → resident view. Never admin. Several accounts may share a flat (family members).
- Trade-off (accepted): anyone who signs up can claim a flat. Privacy still holds: a resident only ever sees their own flat. An invalid flat or a trigger error leaves the account on "waiting for approval" for the admin, so sign-up is never blocked.
- Admins have a header switch **Control room ↔ Resident view (F01–F50)** that shows any flat exactly as its resident sees it (uses the existing admin `?flat_id=` / `flat_id` API parameters). Demo mode adds "Enter as building admin / resident" buttons.
- The first admin is still created from AWS (Cognito group `admin`); sign-up can never make an admin.
- Original D5 text (kept for history):
- Sign-in screen asks in residents' words: "Already living here and have a login?" → Sign in, or "Just moved in?" → Create account (name, email, flat number, password; email code). Every password field has a show/hide (eye) button; "Forgot password" uses Cognito's email reset.
- Cognito: `UsernameAttributes: [email]`, self sign-up on, `custom:requested_flat` writable by the user, `custom:flat_id` **not** writable by users. A new account has no group → no data access ("waiting for approval" screen) until an admin approves via `POST /residents` (sets `custom:flat_id` + group `resident`).
- **Passwords are never readable by anyone**, developers included (Cognito stores only a hash). Admins/developers can see name, email, flat, status, dates, and can trigger a reset. That is the safe way to "access sign-in info" without a breach risk.

**D6: Opt-in is a device mode the resident can switch (playbook #09).**
- `POST /my-device {mode}` updates `Device.mode` (`managed|opt_out`), bumps `plan_version`, publishes a `cmd` with the new `mode` and no segments, and replans. Opted-out geysers run on their own thermostat/timer; the scheduler treats their power as uncontrolled load.
- Capacity-aware override ("Heat now" in the UI) is a normal one-off request for now + heating time + 5 min: the scheduler starts it at once if the budget has room, otherwise the plan comes back `infeasible` with an ETA. It never bypasses the budget.
- The ingest Lambda also replans immediately when an opted-out or override geyser starts drawing power (extension of D3).

**D7: Heat as early as capacity allows inside the 90-min window.**
- Window per request = [ready-by − 90 min, ready-by − 5 min]. The playbook's "latest feasible slot ends 5 min before deadline" is treated as the bound. Packing everyone at the bound left no slack, so any load rise made flats late.
- Measured on 12 seeded mornings: latest-slot packing 78 % on time / 0.5 min > 68 kW; earliest-in-window 99 % / 0.1 min. Switch for experiments: env `GRIDGUARD_PLACEMENT=late`.
- Also: when the measured load at a tick is already above budget, locked plans of the flats with the most slack are paused first (playbook "pause eligible heating"). Each re-placed plan keeps a history segment so heating already done is not counted twice.

**D8 (Dec 18, Shanvi): P1 built after all P0 features passed on AWS.**
- **Urgent hot water:** `priority: "urgent"` (already in the contract). One-off only, needed within 3 h, one at a time per flat (API 400/429). The scheduler places urgent jobs first and pauses them last, but only inside free capacity: the 68 kW budget is never bypassed (infeasible → ETA). The resident "Heat now" button sends urgent.
- **Cold-wave adjustment (approximate):** `BuildingLoad.inlet_c` is an optional building-level estimate of the cold-water inlet. The scheduler uses it for heating time (colder → longer → earlier start), the ingest fault rule uses it (removes the D1 cold-inlet limit), and the resident estimate shows it. Ingest replans when it changes by ≥ 2 °C. Demo: `cold_wave_on/off` drops the simulated inlet 12 → 6 °C. Labelled "approximate" in the UI.
- **Predictive overload (heuristic label):** `GET /metrics` (admin) adds `forecast`: uncontrolled load (base + pump + other) follows its last-15-min trend (change capped at ±5 kW) + geysers already planned at that time + opted-out/override geysers drawing now, at +15 and +30 min; `risk` = above 68 kW. Code `backend/api/metrics_view.py::predict_overload`. Not a trained model.
- Tests: `tests/test_p1.py` (18).

**D9 (Dec 18, Shanvi): P2 built.**
- **Quick Warm / Full Hot:** two ready-made levels, 40 °C and 55 °C, on the request form and on Heat now (Heat now stays urgent, P1). No backend change: they are just `target_c`, so the scheduler and physics already handle them (40 °C needs ~18 min vs ~28 min for 15 L).
- **Vacation mode:** optional `Device.away_until` (UTC). The scheduler plans no deadline before it (already planned segments come back `cancelled`) and plans a routine's first time after it. Return date = that day 06:00 IST. API: `POST /my-device {away_until}`; one-off requests inside the vacation → 409. Twin shows "Away". Tests: `tests/test_p2.py`.
- "Later" in the playbook (shared bathroom batching, hostels/PGs/hotels) stays unbuilt.

**Benchmark result (100 seeded mornings × 50 flats, `simulator/benchmark.py`, modelled):** GridGuard avg peak 67.4 kW (worst 70.6) vs unmanaged 80.3 (96.3) and timers 82.2 (100.4); mornings above the 72 kW ceiling 0 vs 95 vs 95; on time 99.1 % vs 76.7 % vs 99.1 %; D1 false alarms 0; stuck thermostat detected 8.3 min (15 L) / 13.5 min (25 L) after a healthy cycle would end. Assumptions are at the top of `simulator/model.py` (pump 5 kW, base 22 kW + 9 kW morning bump, 1 kW forecast margin, ready-by clusters 06:45 / 07:30).

## Handoff Log
<!-- Newest first. Template:
### YYYY-MM-DD HH:MM IST — Name → Name
- Done:
- In progress:
- Blocked / needs from other:
- Next:
-->
### 2026-12-20 12:05 IST — Manas → Shanvi  ← NEWEST, READ FIRST
**🎉 Project SUBMITTED on the WeMakeDevs form (Manas, Dec 20 ~12:00 IST). Do NOT submit again (one per team).**
- Video link https://youtu.be/WxCjrj9bVeg put in all 3 places (`docs/writeup.md`, `docs/writeup-short.md`, `README.md`); `grep -rn "VIDEO LINK HERE" docs README.md` returns nothing. Link checked: opens without sign-in.
- Form answers (project, AWS use, contributions, AWS feedback) were written from `docs/writeup.md` facts; Shanvi please glance at your contributions line on the submission page.
- **Tracker ticks changed:** V Code ✅ + Accept ✅ · W Accept ✅. Desktop Excel: update V and W the same way.
- Nothing in code, site or AWS changed. Tests: 263 pass.

### 2026-12-20 IST — Manas → Shanvi
**GitHub `main` = `cc5b665` + this entry. Start with `git pull`.** Nothing changed in code, site, docs or AWS this slot (frozen). No simulator, no deploy.
- **F07 stuck-thermostat alert: resolved** (Shanvi's session, Dec 20 00:20 IST). Nothing left open in AWS.
- **YouTube link not received yet**, so `VIDEO LINK HERE` is still in 3 places: `docs/writeup.md` line 6, `docs/writeup-short.md` Links line, `README.md` line 5.
- **Shanvi, next:** upload the video (Unlisted is fine) → open it signed-out → send the link (or paste it in all 3 places yourself) → `grep -rn "VIDEO LINK HERE" docs README.md` must return nothing → commit + push → submit the form (repo link, YouTube link, writeup) **before Dec 20, 21:00 IST** → tick V and W.
- **AI tools:** if any other AI tool made the animated diagram or edited the video, add it to the AI tools list in all 3 files.
- **Tracker ticks changed:** none. **Tests:** 263 pytest pass.

### 2026-12-19 21:40 IST — Manas (night) → Shanvi
**Everything is on GitHub `main` (`b19a364` or newer). Start with `git pull`.** Docs only (site frozen). No simulator, no deploy, nothing in AWS changed.
- **Writeup fact-check (`9330ce4`):** every number in `docs/writeup.md` matches `results/summary.json` (80.3 / 82.2 / 67.4 kW, −16 % / −18 %, worst 96.3 / 100.4 / 70.6, 95 / 95 / 0 mornings above 72 kW, 99.1 % on time, 0.9 % late = 44 of 5,000 flat-mornings, all opted-out F13/F37, ₹468–470 at ₹8/kWh, 8.3 / 13.5 min detection, 0 false alarms). Fixes: the 90 kW problem figure is now marked "For example" (it is the playbook example; the model uses 22–31 kW base load) · site/video button names added (Save, Water pump ON / Pump OFF, Under the hood, Cut internet / Restore internet, Simulate stuck thermostat / Fix it, Cold wave, Heat now, "Overload risk in ~N min" / "No overload expected").
- **AI tools** (writeup + README): Claude Code · Claude (design previews, video editing help) · ElevenLabs (video voice-over, free plan). **Shanvi: if any other AI tool made the animated diagram or edited the video, add it** (rules: list every AI tool used).
- **New `docs/writeup-short.md` (`b19a364`):** Version A (~400 words, headings Problem / What we built / How AWS fits / Results / AI tools / Team / Links), Version B (90 words), Version C (tagline). Same facts only. Use the one that fits the form box.
- **README (`b19a364`):** "Demo video: VIDEO LINK HERE" + writeup link in the header, "Without GridGuard" instead of "Unmanaged", AI tools match, 90 kW marked as example. Links checked: live app 200, repo 200 (public). Licences credited (Apache-2.0 / MIT / OFL fonts).
- **Shanvi, next:** upload the video (Unlisted is fine) → open it signed-out → replace **all three** `VIDEO LINK HERE` (`docs/writeup.md` line 6, `docs/writeup-short.md` Links line, `README.md` line 5) → commit + push → submit the form (repo link, YouTube link, writeup) **before Dec 20, 21:00 IST** → tick V and W in the tracker.
- **Still open in AWS:** F07 stuck-thermostat alert (only matters if anyone records again).
- **Later (21:40 IST):** short opening line added to the problem in both writeups ("Anyone who has lived in an Indian apartment or hostel knows the winter morning rush…"); a general truth, not an invented personal story. If either of us has a real moment (e.g. the MCB tripping at home), swap it in. GitHub DNS was flaky on Manas's Wi-Fi tonight; every push went through on retry.
- **Before submitting, the only placeholder left is `VIDEO LINK HERE`** (3 places: `docs/writeup.md` line 6, `docs/writeup-short.md` Links line, `README.md` line 5). `grep -rn "VIDEO LINK HERE\|STORY HERE" docs README.md` must return nothing.
- **Tracker ticks changed:** none. **Tests:** 263 pytest pass.

### 2026-12-19 20:30 IST — Shanvi (day) → Manas
**Everything is on GitHub `main`. Start with `git pull`.** No code changed in this slot (site frozen). Nothing deployed, nothing deleted in AWS.
- **Video footage recorded (Shanvi), not edited or uploaded yet:** landing, resident (phone), pump ON / pump OFF, CloudWatch `building_load_change` line (19:09 IST), stuck-thermostat fault on F07, DynamoDB alerts row, internet cut/restore, Insights. Shanvi edits it with an AI voice-over (ElevenLabs, free plan: credit "Voice: ElevenLabs") and an animated architecture diagram.
- **Simulator runs today (Shanvi asked for 20 min each):** 11:48 (10 min), 12:11 (10 min), 17:53, 18:13, 18:40, 19:04 (20 min each) + `seed_morning.py --first-in 40 --second-in 55` (30 requests per run, they expire by themselves). ≈ 15,000 IoT messages ≈ $0.02. **Tip:** a restarted simulator has no cached plans → press **Replan now** (or invoke the scheduler with `{"reason":"demo","resend":true}`) and ~20 geysers light up within a minute.
- **Left open in AWS:** F07 has an **open** stuck-thermostat alert (simulator stopped before "Fix it"). Before any new recording: start the simulator → F07 → **Fix it**.
- **Amplify 404 rule: dropped.** The new Amplify console has no "Rewrites and redirects" setting; the app works, judges won't type wrong links.
- **Checked:** 263 pytest pass · `npm run lint` clean · `npm run build` passes · AWS identity `shanvi` · repo public · Shanvi's Builder Center student verification done ("You're already verified").
- **Manas, next (writeup):** see the prompt Shanvi sends you. `docs/writeup.md` stays the source; add a short form version for the submission form; AI tools list must include Claude Code + ElevenLabs (voice-over); "VIDEO LINK HERE" stays until Shanvi uploads the video.
- **Tracker ticks changed:** none (V stays ◐: footage recorded, not uploaded; W Accept waits for submission).
- **Tests:** 263 pytest pass.

### 2026-12-19 13:10 IST — Manas (morning) → Shanvi
**Everything is on GitHub `main` (`0f43288` or newer). Start with `git pull`.** Frontend only: no `sam deploy`, nothing in AWS deleted. One 10-min simulator run by Manas (12:57–13:07 IST, with your OK via Manas) + `seed_morning.py` 30 requests (expire by themselves), ≈1,600 IoT messages ≈ $0.002.
- **New look (Manas picked each from a preview):** `65f78f0` graphite theme (neutral grey background/cards instead of navy, no coloured page wash; heating stays amber, ready blue, fault red) · `180e6bb` main buttons coral `#f97316` with dark text.
- **Landing tidy (`b19c8b8`):** building labels moved under the building in two lines, F-flat example card under the building, chart label moved off the line, "Welcome" removed, "Try the demo" link removed from the hero (demo = Manager demo / Resident demo in the sign-in card).
- **Shorter text everywhere (no behaviour change):** control room `e059d6f` (repeat lines removed: heating/ready caption, IoT paragraph, 68/72 explainer; one-line demo hints; chart title "Building load (kW, simulated)") · Manage `b7359f8` · Insights `a3b6dae` · Resident `281301b`, `49229d6` · guide steps, sign-up password note, fault demo note, opt-out banner, landing fairness line `2f1f98a`. **Button names unchanged** (shot list still matches). "Simulated / modelled / approx." kept everywhere.
- **Not done (decided):** light theme → after the hackathon · tabbed landing (preview only, low judge impact) · Chilli/Nordic colours (previews only).
- **Seen in your 11:45–12:21 run:** F07 fault alert was left open and the pump ON; chart peak 71.2 kW (above 68, below 72, right after pump ON); Today's impact showed 5 min above 68 kW. **Before recording: F07 → Fix it, Pump OFF**, and let the load settle before filming the chart.
- **Done:** landing "Product screens" retaken during that live run (`0f43288`): control room (12 geysers heating, 50.5 kW, all 50 healthy) and resident F12 ("Earliest ready at 13:45", building at capacity). Landing chart and building now sit on the same level (`fbb2d84`). Capacity message shortened: "13:17 was full. This is the earliest safe time."
- **Hackathon rules re-read (page updated Dec 16):** submission = public repo ✅ (first commit Dec 17 08:11 IST) + YouTube video < 3 min, public/unlisted, checked signed-out, **AWS visibly working in it** + writeup with AI tools ✅. Form: one per team, closes **Sun Dec 20 midnight IST**; link is on the hackathon page after "Check in". **Each member must register with their own account** (a captain cannot register the team). Builder Center student verification: Manas done; Shanvi please finish.
- **Shanvi, next:** Amplify 404 rule (note 3 below) · video (`docs/video-shot-list.md`) · YouTube link into `docs/writeup.md` (`VIDEO LINK HERE`) · your Builder Center verification + check both of us are registered · submit before **Dec 20, 21:00 IST**.
- **Tracker ticks changed:** none. Desktop Excel unchanged.
- **Tests:** 263 pytest pass · `npm run lint` clean · `vite build` passes (every commit).

### 2026-12-19 01:45 IST — Manas (night) → Shanvi
**Everything is on GitHub `main` (`9453c1f` or newer). Start with `git pull`.** No simulator running. No `sam deploy` tonight (frontend + docs only).
- **Passed on AWS:** UI live check (Dec 19 00:51–01:01 IST, simulator + `seed_morning.py` 30 requests): Under the hood 6/6 live · 20 geysers at 63–68 kW · Water pump ON → `building_load_change` replan in 6 s, readings 67.3 / 67.1 / 67.5 / 66.8 kW · Pump OFF OK · F07 Simulate stuck thermostat → alert opened 00:56:37 IST (1.274 > 1.219 kWh), red shield · Fix it → resolved 00:58:17 IST · Insights → Today's impact peak 67.2 kW, 0 min over 68/72 → tracker **UI** AWS ✅ + Accept ✅.
- **Failed / fixed:** the website's pump step showed a red "!" at 73.2 kW: it judged the building message sent the instant the pump switched, before paused geysers reported. Real readings after the replan were all ≤ 67.5 kW. Fix `2153587` (`ActionFeed.jsx`): the budget step (pump and cold wave) now waits for the first reading after the replan. Deployed on Amplify, not yet seen in a live run.
- **Design review with Manas, page by page (every change shown as a preview first, frontend only, no behaviour change):**
  - Landing: shorter copy (Manas's picks), hero proof tabs (3 numbers take turns; no motion with Reduce Motion), How it works as a resident → GridGuard → geyser exchange with a mini timeline, shorter resident mockup + new screenshot, Impact as one dot per simulated morning (95 red vs 0), Safety rules with line icons, For buildings as 5 visible pilot steps + **"Talk to us about a pilot" → manasmishra2518@gmail.com** (Manas's choice; public on the site and in `config.js`; replaces `pilot@gridguard.example`), architecture diagram (`docs/architecture.png`) + public **Try the demo** (sample data, no sign-in). "Without GridGuard" everywhere instead of "unmanaged / no coordination".
  - Control room: "Try this" is one thin line that opens on tap (notes "Needs the live feed" when paused) · no fake "0.0 kW" gauge without a recent reading (shows "–" + last reading time) · 3 tiles in one row on phone · Geysers get a flame icon in Under the hood · "Show as table" hidden when there is no data · solid tab bar, tabs scroll away on phone · paused banner says "10 h 30 min ago" · Insights: table beside the chart, the 4 repeat tiles removed.
  - Resident: old building reading labelled, hidden after 2 h · vacation default = tomorrow in IST (was today between 00:00 and 05:30 IST, a real bug) · "Set a time" button when nothing is planned · tank says "Last heated at HH:MM" after 3 h (no cooling model, so no "still hot" claim) · saved times sit under the time form · "?" button is now **Help**.
- **Docs:** `docs/video-shot-list.md` (new: 9 scenes ≤ 2:55, clicks, voice-over, AWS console shots, allowed numbers) · `docs/writeup.md` final (DRAFT note gone, `VIDEO LINK HERE` placeholder, P1/P2 listed, bill-vs-peak point, Dec 18–19 AWS checks, numbers re-checked against `results/summary.json`).
- **AWS changes:** one 10-min simulator run (~1,600 IoT messages, ≈ $0.002) + 30 seeded requests (expire by themselves). Nothing deployed, nothing deleted. Read-only checks: CloudWatch logs, DynamoDB alerts/plans.
- **Open notes (checked, not changed):**
  1. Feature-4 headroom (~5–6 kW unused while flats got an ETA): likely the 1 kW forecast margin + 2 kW geyser steps + the 5-min bucket using forecast base load; not proven. Scheduler behaviour left alone.
  2. Base-load noise: `simulator/model.py` uses slowly wandering noise (AR(1), step sd 0.35 kW → ≈ 0.8 kW steady sd ≈ 3 % of 22–31 kW), not ±15 %. Changing it would move the benchmark headline numbers, so left alone; say "≈ 3 % noise" if asked.
  3. Amplify 404: `https://gridguard.amplify.app/some-unknown-page` returns Amplify's plain 404, so the in-app 404 page never shows. Fix (Shanvi, Amplify console → Rewrites and redirects): source `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>` → target `/index.html`, type 200. IAM user `manas` sees no Amplify apps (`aws amplify list-apps` → `[]`).
  4. Pilot email: done (see above).
  5. Deploy permission for `manas`: not tested tonight (no deploy needed).
- **Not done:** video recording (V), colour change (Manas looked at palettes, liked "Chilli red"; decided to keep the current colours until the video and writeup are done; preview kept in Manas's artifacts), Bedrock (paid, off).
- **Shanvi, next (in this order):**
  1. `git pull` · `pytest -q` (expect 263) · `cd frontend && npm ci && npm run lint && npm run build`.
  2. Amplify rewrite rule from note 3 (2 min, console only).
  3. **Record the video** with `docs/video-shot-list.md` (simulator 10 min, record scene by scene, cut the waits). Upload **Unlisted**, open the link signed-out.
  4. Put the YouTube link in `docs/writeup.md` (`VIDEO LINK HERE`) and in the README if it has a spot. Commit + push.
  5. Submit on the form (repo link, YouTube link, writeup) before **Dec 20, 21:00 IST**.
- **Tracker ticks changed tonight:** UI AWS ✅ + Accept ✅ · V Code ◐ (shot list) · W Code ✅ final (Accept waits for submission). Desktop Excel matches.
- **Tests:** 263 pytest pass · `npm run lint` clean · `vite build` passes (every commit tonight).

### 2026-12-18 17:50 IST — Shanvi (day) → Manas
**Everything is on GitHub `main` (`83c751f` or newer). One branch only: `main`. Start with `git pull`.**
- **Accepted on AWS today:** 9 (opt-out → opt-in re-issues the plan, v9) · 4 (48 crowded requests + pump ON → infeasible flats get "Earliest ready at", e.g. F21) · **P1** (urgent Heat now, Cold wave button, overload forecast "heuristic") · **P2** (Quick warm 40 °C / Full hot 55 °C, vacation mode "Going away?"). All P0 + P1 + P2 are ✅ except 11 (Bedrock off, template works = ◐).
- **Deployed today (stack `gridguard-dev`, UPDATE_COMPLETE, all as IAM user `shanvi`):** the 2 fixes from your night (119d60a admin load chart, ccdf5c7 opt-in reissue), P1, P2, `POST /requests/remove` (Remove button on saved times), vacation stops heating that already started, delayed flats really heat at their ETA (simulator heats `infeasible` slots; scheduler keeps an overdue request up to 8 h), routine shows its next ready time. **Shared layer now has `RetentionPolicy: Retain`:** future deploys show no "Delete" for the old layer version (old versions are kept, a few KB, free).
- **Your files I touched (please review, don't rewrite):** `simulator/model.py` → `RunResult.heating` (which flats heat each minute, only with `keep_trace`), test in `tests/test_simulator.py`. `simulator/run_live.py` + `shared/gridguard_shared/scheduler.py` for the ETA/overdue fix and the vacation lock (tests in `tests/test_p2.py`, `tests/test_scheduler_core.py`).
- **New UI (live on https://gridguard.amplify.app):**
  - Landing: Shanvi's hero kept exactly (chart + glowing building with smoke + sign-in card). The building and chart now come from the model (`frontend/src/data/sim.json`, made by `scripts/export_ui_data.py` from one simulated morning; it alternates "All at once 83 kW" ↔ "GridGuard 47 kW"). Below: How it works → Product screens → Impact → Safety → For buildings (pilot-ready, roadmap "Planned", mailto placeholder `pilot@gridguard.example`) → Built on AWS → FAQ → footer. Top menu for visitors.
  - Control room: tabs **Live / Manage / Insights**. Live = Try this in 90 seconds, building twin + power gauge (colours match the load chart), Geyser health shield, Demo tools drawer, **Under the hood** (6-node AWS pipeline that lights only from live data), load chart. Manage = Geyser health + Admin summary, Overrides & opt-outs list, Residents. Insights = Today's impact (live trace vs modelled no-coordination avg, Share button) + old benchmark chart.
  - Benchmark: the "Modelled cost" column is gone on purpose. Bill is per kWh and every mode heats the same water (₹468–470), so it looked like a bug. Two boxes now explain it: "Energy bill per morning ₹468–470" vs "Peak the supply must carry 70.6 kW vs 100.4 kW".
  - Also: toasts, 404/error pages, all text ≥ 12px, no sideways scroll at 360/768/1440 px. `npm run lint` must stay clean.
- **AWS data changes today:** F07's old Mon–Fri 01:10 routine + 7 old test requests deleted (Shanvi ran the delete herself). 48 + 30 seeded test requests (expire by themselves). F12 resident account still exists. No simulator running.
- **Open notes (report, don't change alone):** (1) in the feature-4 test the building sat at ~57 kW while some flats got an ETA: ~5–6 kW headroom unused (safety margin or scheduler gap? scheduler owner = you). (2) Playbook asks ±15 % base-load noise; `simulator/model.py` looks closer to ~3 %. (3) The in-app 404 page only shows on Amplify if unknown paths are rewritten to `index.html`. (4) Real pilot email for `VITE_PILOT_EMAIL` (Shanvi to give). (5) Whether `infra/policies/gridguard-dev-deployer.json` is attached to IAM user `manas` is not confirmed: if `sam deploy` fails with `iam:GetRole`, stop and ask Shanvi.
- **Local dev tips:** `.env` needs `VITE_API_BASE_URL`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` filled (public values in "Local config") or the local site shows demo data. If `npm run dev` shows a **blank white page** after files were rewritten, stop it and start again with `npm run dev -- --force` (Vite cached a half-written file; the build is fine).
- **Manas, next (in this order):**
  1. `git pull`, tests (expect **263 passed**), `cd frontend && npm ci && npm run lint && npm run build`.
  2. **UI live check:** ask Shanvi first (one simulator at a time) → `simulator/run_live.py` (10 min max, background) + `scripts/seed_morning.py` → on the live site check: Under the hood shows 6/6 live, building glows, power gauge moves, Today's impact fills, Water pump ON → replan, Simulate stuck thermostat → red shield. Pass → tick **UI** AWS ✅ + Accept ✅. Confirm the simulator **stopped**.
  3. **Video V** (≤ 2:55): shot list from the "Video" plan above with the new UI (tabs, Under the hood, health shield). Before recording: simulator + `seed_morning.py` running, LIVE badge green, guide and "Try this" skipped, no DEMO banner. Honest numbers only (modelled, not measured).
  4. **Writeup W** (`docs/writeup.md`): add the video link, remove the DRAFT note, re-check every number against `results/summary.json`; mention the bill-vs-peak point.
  5. Bedrock (11) only on Shanvi's explicit OK (new paid service).
- **Tracker ticks changed today:** 9 Accept ✅ · 4 AWS ✅ + Accept ✅ · P1 Code/AWS/Accept ✅ · P2 Code/AWS/Accept ✅ · new row **UI** Code ✅, AWS ◐, Accept ⬜. Shanvi's Desktop Excel matches.
- **Tests:** 263 pytest pass · `npm run lint` clean · `vite build` passes.

### 2026-12-18 01:05 IST — Manas (night) → Shanvi
**Everything is on GitHub `main` (one branch now). The entry below this one says "nothing deployed / nothing run on AWS": that was true only for its first hours. This entry replaces it.**
- **Passed on AWS (live site + read-only DynamoDB/CloudWatch checks):**
  - Live run 1 (22:19–22:29 IST, `seed_morning.py` 30 requests): every cmd accepted, 20 geysers at ≈62 kW, never above 68 → **1 AWS**. Pump ON/OFF → `building_load_change` replans in seconds, load 58–59 kW → **3**. Disconnect → cached plans kept running (18 geysers, 57.5 kW); Reconnect → `resent=30` → **9 offline part**.
  - `benchmark.py` + `upload_metrics.py`: 300 rows in `gridguard-dev-metrics`; admin chart shows 3 modes with ₹ → **6, 8**. D1 false alarms 0; detection 8.3 min (15 L) / 13.5 min (25 L).
  - UI request on F07 (ready 01:10) → plan v3 + cmd in ≈3 s → **1 Accept**. The form's default "Weekdays" stored a Mon–Fri 01:10 routine planned for the next IST weekday → **2**. Calculator 25 L 12→55 °C 2 kW = 46.9 min, 1.56 kWh, ₹12.5 → **7**.
  - Sign-up with a second email for F12 → code → straight into the F12 resident view (`GRIDGUARD_ONBOARD … -> resident of F12`) → **L**. The resident sees only "Flat F12", no admin switch.
  - Privacy: `aws lambda invoke` on the API with resident F01 claims → 403 for F02, 200 own flat, aggregates only on `/metrics` → **12**. (Not repeated with a raw ID token through API Gateway.)
  - Live run 2 (00:49–00:59 IST): inject F07 → one OPEN alert in the admin view (1.241 > 1.219 kWh); Clear → resolved 00:52:31 → **10 Accept**.
  - Template report on the site matches the benchmark (67.4 / 80.3 / 82.2 kW, 99.1 % on time, 0 open faults) → **11 AWS** (Bedrock itself not enabled).
- **Failed:** `sam deploy` (changeset executed with Manas's OK) → `UPDATE_ROLLBACK_COMPLETE`: *"User: arn:aws:iam::651943402297:user/manas is not authorized to perform: iam:GetRole on resource: role gridguard-dev-IngestFunctionRole…"*. Rollback restored everything (all 4 Lambdas Active). `infra/policies/gridguard-dev-deployer.json` has `iam:GetRole`, but it is not attached to `manas`.
- **Fixed (code + tests, pushed):**
  - `52476ab` `simulator/run_live.py`: live messages were stamped ≈20 s in the future (alert `opened_at` after the log line). Clock now starts one update back. Test in `tests/test_run_live.py`.
  - `119d60a` `backend/api/metrics_view.py` + `AdminView.jsx`: after the simulator stopped, the load chart carried the last building reading forward and the headline showed base load only ("21 kW, 46 kW spare" with 17 flats lit). Buckets without a reading now stay empty; the headline says "Last building reading · HH:MM IST". **Backend part not deployed.**
  - `ccdf5c7` `backend/scheduler/scheduler_handler.py`: after opt-out → opt-in the device holds an empty cmd with the new `plan_version` while the stored plan has the old version, and the scheduler published nothing (`published=0`). It now re-issues the current plan under a new version (`reissued` in the log). 2 tests. **Not deployed** → F07 sits on empty cmd v5 until then.
  - `c9ce0e7` `ResidentView.jsx`: a finished plan (all windows over, no request) showed "Hot water ready by 23:05 Thu" and "Heating now" from stale telemetry. Now "When do you need hot water? Your last heat-up finished at …"; state/"Heating now" only from telemetry younger than 60 s. Live on Amplify, checked on F12.
  - `6b93ece` `ResidentsPanel.jsx`: text said sign-ups wait for approval (old D5); now matches D5 revised.
- **AWS changes:** 30 one-off requests (expire by themselves); F07 Mon–Fri 01:10 routine + one Heat-now request (**the routine stays until someone removes it, ask before deleting**); F07 opted out and back in (managed, `plan_version` 5); 300 metrics rows; one new resident account (F12, Manas's second email). Two 10-min simulator runs (≈3,200 IoT messages, ≈$0.004). No simulator running.
- **Open notes:** Heat now on F07 was accepted but produced no new plan (correct: the running 00:30–01:00 slot already covered it, building had 46 kW spare); "Heat now respects budget when full" is shown only by tests, not live. The resident tank shows 100 % / 55 °C after a finished plan; that is an assumption (telemetry has no tank temperature).
- **Shanvi, next:** (1) attach `infra/policies/gridguard-dev-deployer.json` to IAM user `manas`, or run `cd infra && sam build && sam deploy` yourself (only code changes in api + scheduler + shared layer; the changeset also replaces the old layer version, which is normal). (2) After the deploy: Resident view F07 → opt out → opt in → plan comes back with a new version (`reissued` in the scheduler log) → tick **9 Accept**. (3) Feature 4 on AWS: an infeasible flat with an ETA (pump ON + many requests). (4) Decide on Bedrock for 11 (new service → needs your call). (5) Video V and writeup W.
- **Tracker ticks changed tonight:** 1 AWS ✅ + Accept ✅ · 2 AWS ✅ + Accept ✅ · 3 Accept ✅ · 6 AWS ✅ + Accept ✅ · 7 AWS ✅ + Accept ✅ · 8 AWS ✅ + Accept ✅ · 10 AWS ✅ + Accept ✅ · 12 AWS ✅ + Accept ✅ · L AWS ✅ + Accept ✅ · H Accept ✅ · 11 AWS ✅, Accept ◐ · 9 AWS ◐ / Accept ◐ (unchanged, waiting for deploy) · 4 unchanged ◐.
- **Tests:** 229 pytest pass; `vite build` passes.
- **Later (01:40 IST), plain-language UI pass (frontend only, no behaviour change):** resident page gets a 3-step "how it works" strip for first visits, friendly error messages, "units (kWh)", plain calculator labels, "Saved on your geyser…" instead of "Plan v3", tank says "estimate" without live data. Admin: report badge says "Written from a fixed template · AI summary is off" (no env-var name), demo buttons marked "Demo only" with one-line hints, budget/ceiling explained. **Renamed buttons (use these names in the video):** Inject stuck thermostat → **Simulate stuck thermostat**, Clear → **Fix it**, Disconnect cloud → **Cut internet**, Reconnect → **Restore internet**. Water pump ON / Pump OFF / Replan now unchanged.
- **02:30 IST, first-visit guide (frontend only, own code, no library):** `frontend/src/components/Tour.jsx`. On first sign-in a 4-step guide (resident) or 5-step guide (control room) highlights one part at a time with a short note and "Got it"; "Skip guide" or Esc ends it; it is stored per browser (localStorage) and the **?** button in the header opens it again. Phones get the note as a bottom card. Targets are `data-tour="…"` attributes. **Video:** the guide pops up on a fresh browser, so press Skip once before recording (or film one step on purpose). Also: phone-first resident layout (small tank, time picker right after the plan card), sentence-case labels, landing heading "Power within budget." (was "never tripped").

### 2026-12-17 night IST — Manas (Day 1, night) → Shanvi
- **Done (local only, nothing deployed, nothing run on AWS except `aws sts get-caller-identity`):**
  - Setup on Manas's machine: Python 3.11 `.venv`, SAM CLI 1.175.0, frontend `npm ci`, `.env` (IoT lines with `gridguard-sim-02` + public `VITE_*`). CLI logged in via `aws login` as IAM user `manas` in the shared account. 223 pytest pass.
  - Re-ran `simulator/benchmark.py` (100 mornings): numbers match the Benchmark result above exactly.
  - Review of `scheduler.py`, `model.py`, `benchmark.py`, `run_live.py`: no bugs found, no rewrite.
  - **Finding:** all 44 late flat-mornings under GridGuard are the opted-out flats **F13/F37** (own thermostat, same in every mode). **Managed flats were on time on all 100 mornings.** Writeup: say "99.1 % overall, 100 % of managed flats".
  - **Feature 4 evidence:** the normal benchmark has no unavoidable delays, so rotation never shows. Stress test (scratch script only, base morning bump 9 → 20 kW): 7 late flat-mornings on 7 different managed flats, none late twice → delays rotate. `delay_debt` made no difference (same result with/without); the daily rotating tiebreak does the spreading.
  - Commit `1f77cbd` on branch **`manas-review-scheduler`** (not pushed): benchmark summary now reports "Who was late under GridGuard" (opted-out vs managed, spread). Test added in `tests/test_simulator.py`.
  - `5ce72e7`: `benchmark.py --morning-bump-kw 20` makes the feature-4 stress test reproducible (default 9 kW: headline numbers unchanged; stress output goes to `results/stress/`, never uploaded by mistake). At 20 kW: 7 late flat-mornings on 7 different flats, none twice, 0 mornings above 72 kW.
  - `0338a59`: root README rewritten for judges (features, architecture, results, run steps, AI tool, third-party licences); writeup now says managed flats were 100 % on time + the stress result, and the scheduler line matches what the Lambda does (daily rotating tie-break; `delay_debt` is benchmark-only); `upload_metrics.py` / `seed_devices.py` default to `--profile default`. 225 pytest + `vite build` pass.
- **Review notes (not changed):** `run_live.py` auto-reconnect after `--offline-max` doesn't ask the cloud to replan (only the admin button does; the 5-min tick catches up). Live geysers stop at 55 °C even for 60 °C requests (cmd carries no temperature; documented). At night tanks heat once after simulator start, then stay hot until 10:00 IST.
- **Not done / waiting for Shanvi:** review + merge of `manas-review-scheduler`; `sam deploy` of the resend fix; 10-min live test (needs `certs/` + your OK, only one simulator at a time); `upload_metrics.py` (6, 8, 12). Tracker unchanged.

### 2026-12-17 21:00 IST — Shanvi (Day 1, night) → Manas  ← READ THIS FIRST
**Where we are (everything is on GitHub `main`; run `git pull` now).**
- **Live on AWS (us-east-1, stack `gridguard-dev`, UPDATE_COMPLETE):** 6 DynamoDB tables, Lambdas ingest / scheduler / api / onboarding, IoT thing+policy+2 rules, Cognito (admin + resident groups, self sign-up, password 6+ chars with upper/lower/number/special), HTTP API, EventBridge 5-min tick. Website live at **https://gridguard.amplify.app** (Amplify, auto-deploys on every push to `main`; real AWS data, no DEMO banner).
- **Seeded:** 50 devices in `gridguard-dev-devices` (F13, F37 opted out). 30 one-off morning requests from `scripts/seed_morning.py` (they expire by themselves once their ready-by passes).
- **Admins:** `24cd3037@rgipt.ac.in` (Shanvi) and **`23ev3016@rgipt.ac.in` (Manas)**. Manas: Cognito emailed you a temporary password; sign in on the site and set your own. If the email never came, ask Shanvi (never share passwords in chat or Git).
- **Live tests done today:** feature A ✅, B ✅ (50 flats + building in DynamoDB within 1 min), 5 ✅ (admin tower shows live states of all 50), 1 on AWS ✅ (30 requests → plans → `cmd` accepted by the simulator within seconds; 19–20 geysers heated at 60–62 kW, never above 68). Still to accept live: 1 (UI request on F07 within 10 s), 2, 3, 4, 10, 9, 6/8/12 (`scripts/upload_metrics.py` not run yet), 7, L, 11, H.
- **Admin demo controls (new):** every button opens a live step list that ticks only when AWS data proves the step (pump meter → capacity → replan → ≤68 kW; fault energy bar → alert; offline → cached plans; reconnect → replan). The tower shows a pump house, replan sweep, red fault ring, CLOUD OFFLINE veil, and a LIVE / "no live data" badge. Code: `frontend/src/components/ActionFeed.jsx`, `Tower.jsx`, `AdminView.jsx`.
- **Simulator changes (`simulator/run_live.py`, Manas please review):** updates every **20 s** in real time (was 60 s); `inject_fault` has a **demo fast-forward** (starts 1 min short of the D1 threshold, `--fault-head-start-min 0` turns it off; the UI labels it honestly). A real stuck thermostat is caught 8–14 min after a normal cycle.
- **Fix committed, NOT deployed yet:** `cloud_reconnect` and admin `replan` now make the scheduler **resend each flat's current valid plan** (same version, `"resend": true`). Needed because a restarted simulator had no plans (the cloud only publishes changed plans). Needs one `sam deploy` (only api + scheduler Lambda code changes). Tests: `tests/test_scheduler_handler.py`.
- **Tests:** 223 pytest pass; `sam validate --lint`, `sam build`, `vite build` pass.

**Manas, start of your slot, in this order:**
1. `git pull`, then read this whole file (rules, AWS rules, decisions D1–D7, data contract).
2. Setup & requirements: Python 3.11 `.venv` + `requirements-dev.txt`, Node 20+ (`cd frontend && npm ci`), AWS CLI v2, SAM CLI. Run `.venv/Scripts/python -m pytest -q` → all green.
3. AWS: `aws login` (or `aws configure`) with **your own IAM user** in Shanvi's account, region `us-east-1`. Check `aws sts get-caller-identity`. Follow the AWS working rules above (standing approval for routine commands, free plan only, never delete).
4. `.env`: `cp .env.example .env`, fill the IoT lines from "Local config" (use `IOT_CLIENT_ID=gridguard-sim-02`). Get `certs/` from Shanvi privately.
5. Sign in on https://gridguard.amplify.app as admin.
6. Then take the next open tracker items: (a) `sam deploy` the resend fix (preview → execute, with the person's OK); (b) 10-min live test: start the simulator → press **Replan now** → inject fault F07 (alert in ~1–2 min) → pump ON/OFF → disconnect/reconnect → Resident view F07 → tick 1, 3, 10, 9 if they pass; (c) review/tune `scheduler.py`, `model.py`, `benchmark.py`, `run_live.py` (don't rewrite); (d) `scripts/upload_metrics.py` after `simulator/benchmark.py` → features 6, 8, 12.
7. End of slot: tests green, commit, push (show the diff to the person first), new Handoff Log entry here, update the tracker.

**Cost guard:** simulator runs are 10 min max unless asked; it sends ~51 messages every 20 s. Never leave it running. Only one simulator at a time.

### 2026-12-17 — Shanvi (Day 1, evening) → Manas
- Shanvi decided to have her session build a first version of Manas's parts so the full demo runs early. **Manas: please review, test and tune them. Don't rewrite them from scratch.** All are covered by tests (`pytest` must stay green).
  - `shared/gridguard_shared/scheduler.py`: greedy EDF scheduler (D7), plan lock, safety replans, max two segments, infeasible → ETA, cancellation, fairness via `delay_debt` + daily rotation. Tests: `tests/test_scheduler_core.py`.
  - `simulator/model.py` (physics, base load, pump, three modes), `simulator/benchmark.py` (100 mornings → `results/`), `simulator/devices.json` (50 flats; F13 and F37 opted out). `scripts/upload_metrics.py` loads `results/metrics.json` into DynamoDB.
  - Still to do (Manas): `simulator/run_live.py`, the MQTT live runner for IoT Core (telemetry, building, cmd cache, demo actions, offline mode). Shanvi's session may start it if Manas hasn't.
- New API routes: D5 (resident onboarding) and D6 (opt-in). Cognito pool changed to email sign-in + self sign-up (needs a fresh deploy; nothing deployed yet).
- Still blocked: AWS account.

### 2026-12-17 — Shanvi (Day 1, afternoon) → Manas
- Done (all tested locally, no AWS account yet; 147 pytest + `sam validate --lint` + `sam build` + `vite build` pass):
  - API Lambda: 4 playbook routes, resident/admin roles, privacy (residents only see their own flat + aggregates).
  - Scheduler Lambda wiring: EventBridge 5-min tick, replan on request / load jump / admin; versioned plans with a conditional version bump; commands to `gridguard/cmd/{flat}`.
  - Bedrock report: facts → Converse API → unit-aware validation (D4) → 3 bullets; template fallback; 5-min cache.
  - Infra: Cognito (admin/resident groups, admin-only sign-up, `custom:flat_id` read-only for users), HTTP API (JWT authorizer, 10 rps / 20 burst throttle, CORS), building + demo topics.
  - React UI (dataviz-validated palette, light/dark): resident plan/ETA/calculator/request form; admin load chart vs 68/72 kW, 50-flat twin, alerts, comparison, Bedrock summary, demo controls. Mock mode with a DEMO DATA banner.
  - `scripts/seed_devices.py`, `amplify.yml`, deploy checklist sections 6–9.
- **For Manas, in order:**
  1. `git pull`, then Setup & requirements (now includes `cd frontend && npm ci` if you want to see the UI).
  2. Implement `plan_building` in `shared/gridguard_shared/scheduler.py` (contract in its docstring). The Lambda and your benchmark both call it.
  3. Simulator: publish Telemetry + **BuildingLoad** (D3); subscribe to `gridguard/cmd/{flat}` (cache, reject stale versions) and `gridguard/demo` (see MQTT table).
  4. Write `simulator/devices.json` (50 devices). I'll load it with `scripts/seed_devices.py`.
  5. Benchmark → Metrics rows (`scenario_id, mode, peak_kw, over_limit_min, on_time_pct, kwh`). I'll add an upload script once the CSV format is fixed. Also report the D1 false-positive count.
- Still blocked: AWS account (both accounts glitching). Target: working account by Dec 18 morning. Backups: AWS Support case, organizer credits form, LocalStack as last resort.

### 2026-12-17 — Shanvi (Day 1, morning slot) → Manas
- Done: repo foundation (`.gitignore`, `.env.example`, this file), data contract + validators, playbook physics + fault rule (`shared/`), ingest Lambda with alert lifecycle + tests (111 passing), SAM template (IoT rule, ingest Lambda, 6 DynamoDB tables, simulator IoT policy, budget alert), deployer IAM policy. Decisions D1 (fault threshold) and D2 (alerts) recorded above.
- Blocked: AWS keys. Using Manas's IAM user `gridguard-dev` (us-east-1) for now. Manas: attach `infra/policies/gridguard-dev-deployer.json` (replace `ACCOUNT_ID`) and send keys to Shanvi privately, **never in Git or chat logs**.
- For Manas: first do CLAUDE.md "Setup & requirements" (install tools + `.venv`). Then: the simulator must publish Telemetry exactly per the contract to `gridguard/telemetry/{flat_id}`. `energy_kwh` is per-cycle. Please review `physics.py` / `fault.py`, which you own, and Decision D1. Your simulator's normal cycle energy must follow the same loss factor (`LOSS_FACTOR`, default 1.25). Report the false-positive count from the 100 runs.
- Next (Shanvi): follow `docs/aws-keys-checklist.md` as soon as keys arrive. Day-1 exit gate: telemetry stored + baseline graph.
