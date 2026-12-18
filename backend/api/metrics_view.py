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


def predict_overload(trace: list[dict[str, Any]], scheduled: list[tuple[datetime, datetime, float]],
                     unmanaged_kw: float, now: datetime, budget_kw: float,
                     horizons_min: tuple[int, ...] = (15, 30)) -> dict[str, Any]:
    """P1 predictive overload. HEURISTIC, not a forecast model: the uncontrolled load (base + pump + other)
    follows its trend over the last 15 min (linear, change capped at ±5 kW), plus the geysers already planned
    for that time, plus opted-out/override geysers drawing power now. Risk = above the planning budget."""
    pts = [(datetime.strptime(b["t"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc),
            b["base_kw"] + b["pump_kw"] + b["other_kw"]) for b in trace if b.get("total_kw") is not None]
    if not pts:
        return {"available": False, "label": "heuristic"}
    recent = [p for p in pts if p[0] >= pts[-1][0] - timedelta(minutes=15)]
    t_last, u_last = recent[-1]
    slope = 0.0   # kW per minute
    if len(recent) >= 2 and recent[-1][0] > recent[0][0]:
        slope = (recent[-1][1] - recent[0][1]) / ((recent[-1][0] - recent[0][0]).total_seconds() / 60)
    points = []
    for h in horizons_min:
        at = now + timedelta(minutes=h)
        trend = max(-5.0, min(5.0, slope * (at - t_last).total_seconds() / 60))
        planned = sum(kw for s, e, kw in scheduled if s <= at < e)
        kw = _r(u_last + trend + planned + unmanaged_kw, 1)
        points.append({"in_min": h, "at": at.strftime("%Y-%m-%dT%H:%M:%SZ"), "kw": kw, "over": kw > budget_kw})
    first = next((p for p in points if p["over"]), None)
    return {"available": True, "label": "heuristic", "budget_kw": budget_kw, "points": points,
            "risk": first is not None, "risk_in_min": first["in_min"] if first else None,
            "peak_kw": max(p["kw"] for p in points)}


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)
