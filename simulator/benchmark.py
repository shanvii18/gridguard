"""100 seeded mornings benchmark (playbook #06, #08, #12): unmanaged vs individual timers vs GridGuard.

Every mode sees identical inputs per morning (same seed → same ready-by times, targets, base-load trace,
pump runs, inlet temperature). GridGuard runs the exact scheduler code the AWS Lambda runs.
Also reports Decision D1 evidence: fault-rule false alarms on healthy geysers, and detection latency for an
injected stuck thermostat.

Usage (repo root):
  .venv/Scripts/python simulator/benchmark.py              # 100 mornings → results/
  .venv/Scripts/python simulator/benchmark.py --mornings 10
Outputs (gitignored): results/benchmark_runs.csv, results/metrics.json (Metrics contract rows for
scripts/upload_metrics.py), results/summary.md.
"""
from __future__ import annotations

import argparse
import csv
import json
import statistics as st
import sys
import time
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "shared"), str(ROOT / "simulator")]

import model  # noqa: E402
from gridguard_shared.contract import Metrics  # noqa: E402

MODES = ("unmanaged", "timer", "gridguard")
LABEL = {"unmanaged": "Unmanaged", "timer": "Individual timers", "gridguard": "GridGuard"}
DEBT_DECAY = 0.5      # fairness memory: yesterday's lateness counts half today


def run(mornings: int, out_dir: Path, morning_bump_kw: float = model.BASE_MORNING_BUMP_KW) -> dict:
    fleet = model.load_fleet()
    out_dir.mkdir(parents=True, exist_ok=True)
    rows, debt = [], {}
    gg_late: Counter = Counter()     # GridGuard: flat → mornings late (feature 4 evidence: do delays rotate?)
    t0 = time.time()
    for seed in range(mornings):
        sc = model.make_scenario(seed, fleet, morning_bump_kw=morning_bump_kw)
        for mode in MODES:
            r = model.simulate(sc, fleet, mode, delay_debt=debt if mode == "gridguard" else None)
            if mode == "gridguard":   # rotate unavoidable delays: late flats get priority next morning
                gg_late.update(r.late_flats.keys())
                debt = {f: v * DEBT_DECAY for f, v in debt.items() if v * DEBT_DECAY >= 0.5}
                for f, late in r.late_flats.items():
                    debt[f] = debt.get(f, 0) + max(late, 0)
            m = r.metrics_row()
            Metrics.from_dict(m)   # contract check
            rows.append({**m, "over_ceiling_min": r.over_ceiling_min, "late_flats": len(r.late_flats),
                         "max_late_min": max(r.late_flats.values(), default=0), "false_alarms": r.false_alarms,
                         "replans": r.replans, "real_inlet_c": round(sc.real_inlet_c, 2)})
        if (seed + 1) % 10 == 0:
            print(f"  {seed + 1}/{mornings} mornings ({time.time() - t0:.0f}s)", flush=True)

    # D1: detection latency for a stuck thermostat, every tank size / target in the fleet, per morning inlet.
    latencies = []
    for seed in range(mornings):
        sc = model.make_scenario(seed, fleet, morning_bump_kw=morning_bump_kw)
        for d in fleet[:3]:          # 15 L, 15 L, 25 L
            lat = model.fault_detection_latency_min(d, sc.target_c[d.flat_id], sc.real_inlet_c)
            if lat is not None:
                latencies.append((d.tank_l, lat))

    with open(out_dir / "benchmark_runs.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    (out_dir / "metrics.json").write_text(json.dumps(
        [{k: r[k] for k in ("scenario_id", "mode", "peak_kw", "over_limit_min", "on_time_pct", "kwh")} for r in rows],
        indent=1), encoding="utf-8")

    summary = {"mornings": mornings, "flats": len(fleet), "morning_bump_kw": morning_bump_kw, "modes": {}}
    for mode in MODES:
        rs = [r for r in rows if r["mode"] == mode]
        summary["modes"][mode] = {
            "peak_kw_avg": round(st.mean(r["peak_kw"] for r in rs), 1),
            "peak_kw_worst": round(max(r["peak_kw"] for r in rs), 1),
            "over_limit_min_avg": round(st.mean(r["over_limit_min"] for r in rs), 1),
            "over_ceiling_min_avg": round(st.mean(r["over_ceiling_min"] for r in rs), 1),
            "mornings_over_ceiling": sum(r["over_ceiling_min"] > 0 for r in rs),
            "on_time_pct_avg": round(st.mean(r["on_time_pct"] for r in rs), 1),
            "on_time_pct_worst": round(min(r["on_time_pct"] for r in rs), 1),
            "max_late_min": round(max(r["max_late_min"] for r in rs), 1),
            "kwh_avg": round(st.mean(r["kwh"] for r in rs), 1),
            "false_alarms": sum(r["false_alarms"] for r in rs),
        }
    g, u, t = (summary["modes"][m] for m in ("gridguard", "unmanaged", "timer"))
    summary["peak_reduction_vs_unmanaged_pct"] = round(100 * (1 - g["peak_kw_avg"] / u["peak_kw_avg"]), 1)
    summary["peak_reduction_vs_timer_pct"] = round(100 * (1 - g["peak_kw_avg"] / t["peak_kw_avg"]), 1)
    summary["fault_detection_latency_min"] = {
        f"{tank}L": {"avg": round(st.mean(x for k, x in latencies if k == tank), 1),
                     "max": round(max(x for k, x in latencies if k == tank), 1)}
        for tank in sorted({k for k, _ in latencies})}
    summary["healthy_samples_false_alarms"] = sum(m["false_alarms"] for m in summary["modes"].values())
    # Fairness (feature 4): opted-out flats run on their own thermostat in every mode, so their lateness is not
    # GridGuard's to fix; for managed flats, count how many different flats waited and the most any one waited.
    opted_out = {d.flat_id for d in fleet if d.mode == "opt_out"}
    managed_late = {f: n for f, n in gg_late.items() if f not in opted_out}
    summary["gridguard_fairness"] = {
        "late_flat_mornings_opt_out": sum(n for f, n in gg_late.items() if f in opted_out),
        "late_flat_mornings_managed": sum(managed_late.values()),
        "managed_flats_ever_late": len(managed_late),
        "max_mornings_late_one_managed_flat": max(managed_late.values(), default=0),
    }
    (out_dir / "summary.md").write_text(render(summary), encoding="utf-8")
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    return summary


def render(s: dict) -> str:
    lines = [f"# GridGuard benchmark: {s['mornings']} seeded mornings × {s['flats']} flats",
             "", "Identical inputs per morning for every mode. Modelled, not measured (simulated building).", ""]
    if s.get("morning_bump_kw", model.BASE_MORNING_BUMP_KW) != model.BASE_MORNING_BUMP_KW:
        lines += [f"**Stress test:** morning base-load bump {s['morning_bump_kw']:g} kW instead of "
                  f"{model.BASE_MORNING_BUMP_KW:g} kW (less headroom, so some delays are unavoidable). "
                  "Not the headline result.", ""]
    lines += [
             "| Mode | Avg peak kW | Worst peak kW | Min > 68 kW | Min > 72 kW | Mornings > 72 kW | On time avg | On time worst | Max late min | kWh avg |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for mode in MODES:
        m = s["modes"][mode]
        lines.append(f"| {LABEL[mode]} | {m['peak_kw_avg']} | {m['peak_kw_worst']} | {m['over_limit_min_avg']} | "
                     f"{m['over_ceiling_min_avg']} | {m['mornings_over_ceiling']} | {m['on_time_pct_avg']}% | "
                     f"{m['on_time_pct_worst']}% | {m['max_late_min']} | {m['kwh_avg']} |")
    lines += ["", f"Peak reduction: {s['peak_reduction_vs_unmanaged_pct']}% vs unmanaged, "
                  f"{s['peak_reduction_vs_timer_pct']}% vs individual timers (average morning peak).", "",
              f"Fault rule (D1): {s['healthy_samples_false_alarms']} false alarms on healthy geysers across all modes "
              f"and mornings (checked every 1-min sample while heating).",
              "Stuck-thermostat detection after a healthy cycle would have ended: " + ", ".join(
                  f"{k} avg {v['avg']} min (max {v['max']})" for k, v in s["fault_detection_latency_min"].items()) + "."]
    fair = s.get("gridguard_fairness")
    if fair:
        lines += ["", f"Who was late under GridGuard: {fair['late_flat_mornings_opt_out']} flat-mornings on opted-out "
                      f"flats (own thermostat, not scheduled); {fair['late_flat_mornings_managed']} on managed flats, "
                      f"spread over {fair['managed_flats_ever_late']} flats, at most "
                      f"{fair['max_mornings_late_one_managed_flat']} morning(s) for any one flat."]
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mornings", type=int, default=100)
    ap.add_argument("--out", type=Path, default=None, help="default results/ (stress runs: results/stress/)")
    ap.add_argument("--morning-bump-kw", type=float, default=model.BASE_MORNING_BUMP_KW,
                    help=f"stress test for fairness: morning base-load bump (default {model.BASE_MORNING_BUMP_KW:g})")
    a = ap.parse_args()
    stress = a.morning_bump_kw != model.BASE_MORNING_BUMP_KW
    # a stress run never lands in results/metrics.json, so it can't be uploaded as the headline benchmark by mistake
    out = a.out or (ROOT / "results" / "stress" if stress else ROOT / "results")
    s = run(a.mornings, out, a.morning_bump_kw)
    print(render(s))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
