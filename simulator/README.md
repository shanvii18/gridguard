# simulator/ (owner: Manas)

50-flat building model and the 100-morning benchmark (playbook slides 06, 08, 12).

| File | What it does |
|---|---|
| `devices.json` | The fleet: 50 flats, 15 L or 25 L storage geysers at 2 kW. F13 and F37 have opted out. Load with `scripts/seed_devices.py`. |
| `model.py` | Geyser physics (same equation and 1.25 loss factor as `shared/`), base load + pump, and the three modes: unmanaged, individual timers, GridGuard. GridGuard calls the **same** `plan_building` the AWS Lambda runs. |
| `benchmark.py` | 100 seeded mornings × 3 modes, identical inputs per morning → `results/` (gitignored). Also reports Decision D1 false alarms and detection latency, and who was late under GridGuard (opted-out vs managed flats). |
| `run_live.py` | Live MQTT runner for AWS IoT Core: 50 flats + building every 20 s, plan cache, demo actions, offline mode. `--dry-run` prints instead of connecting. |

```bash
.venv/Scripts/python simulator/benchmark.py            # ≈15 s → results/summary.md, metrics.json, benchmark_runs.csv
.venv/Scripts/python simulator/benchmark.py --morning-bump-kw 20   # fairness stress test → results/stress/ (never uploaded)
.venv/Scripts/python simulator/run_live.py --dry-run --minutes 3   # no AWS
.venv/Scripts/python scripts/upload_metrics.py results/metrics.json --profile default   # writes to DynamoDB
```
All figures are modelling assumptions (top of `model.py`), not measured site data.
