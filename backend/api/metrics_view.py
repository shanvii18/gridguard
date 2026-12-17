"""Pure functions that turn stored rows into what the dashboards show. No AWS calls here."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

from gridguard_shared.contract import SCENARIO_MODES, parse_utc

MODE_ORDER = ("unmanaged", "timer", "gridguard")


def _r(x: float, nd: int = 1) -> float:
    return round(float(x), nd)


def summarize_benchmark(rows: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """Aggregate Metrics rows (one per scenario × mode) into per-mode averages / worst cases."""
    by_mode: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        if r.get("mode") in SCENARIO_MODES:
            by_mode[r["mode"]].append(r)
    modes = {}
    for m in MODE_ORDER:
        rs = by_mode.get(m)
        if not rs:
            continue
        n = len(rs)
        modes[m] = {
            "runs": n,
            "peak_kw_avg": _r(sum(float(x["peak_kw"]) for x in rs) / n),
            "peak_kw_worst": _r(max(float(x["peak_kw"]) for x in rs)),
            "over_limit_min_avg": _r(sum(float(x["over_limit_min"]) for x in rs) / n),
            "on_time_pct_avg": _r(sum(float(x["on_time_pct"]) for x in rs) / n),
            "kwh_avg": _r(sum(float(x["kwh"]) for x in rs) / n),
        }
    out: dict[str, Any] = {"scenarios": max((v["runs"] for v in modes.values()), default=0), "modes": modes}
    g = modes.get("gridguard")
    for base in ("unmanaged", "timer"):
        b = modes.get(base)
        if g and b and b["peak_kw_avg"] > 0:
            out[f"peak_reduction_vs_{base}_pct"] = _r(100 * (1 - g["peak_kw_avg"] / b["peak_kw_avg"]))
    return out


def bucket_start(ts: str, minutes: int = 5) -> datetime:
    dt = parse_utc(ts, "timestamp")
    return dt.replace(minute=dt.minute - dt.minute % minutes, second=0)


def load_trace(flat_rows: dict[str, list[dict[str, Any]]], building_rows: list[dict[str, Any]],
               since: datetime, until: datetime, minutes: int = 5) -> list[dict[str, Any]]:
    """Building load per 5-min bucket: sum of each flat's latest kW in the bucket + base/pump/other.
    A bucket without a building reading has no total: carrying the last base load forward while the geysers
    count as 0 would show a load nobody measured (e.g. after the simulator stops: base only, "46 kW spare")."""
    def latest_per_bucket(rows):
        best: dict[datetime, dict[str, Any]] = {}
        for r in rows:
            b = bucket_start(r["timestamp"], minutes)
            if b not in best or r["timestamp"] > best[b]["timestamp"]:
                best[b] = r
        return best

    geysers: dict[datetime, float] = defaultdict(float)
    for rows in flat_rows.values():
        for b, r in latest_per_bucket(rows).items():
            geysers[b] += float(r["kw"])
    bld = latest_per_bucket(building_rows)

    out, t = [], bucket_start(since.strftime("%Y-%m-%dT%H:%M:%SZ"), minutes)
    while t <= until:
        last_b = bld.get(t)   # measured in this bucket only; the simulator sends every 20 s while it runs
        base = float(last_b["base_kw"]) if last_b else None
        pump = float(last_b["pump_kw"]) if last_b else None
        other = float(last_b["other_kw"]) if last_b else None
        g = _r(geysers.get(t, 0.0), 2)
        total = _r(g + base + pump + other, 2) if last_b else None
        out.append({"t": t.strftime("%Y-%m-%dT%H:%M:%SZ"), "geysers_kw": g, "base_kw": base, "pump_kw": pump,
                    "other_kw": other, "total_kw": total})
        t += timedelta(minutes=minutes)
    return out


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)
