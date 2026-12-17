"""Amazon Bedrock admin report — playbook slide 11:
computed metrics JSON → Bedrock → number validation → 3 short admin bullets.
Only supported figures, no invented savings. If Bedrock is unavailable or its answer fails
validation, a deterministic template is used. Model ID is configurable (BEDROCK_MODEL_ID).
Bedrock explains results. It never controls geysers.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import time
from typing import Any

from gridguard_shared import aws

log = logging.getLogger(__name__)

MAX_TOKENS = int(os.environ.get("BEDROCK_MAX_TOKENS", "400"))
CACHE_SECONDS = int(os.environ.get("REPORT_CACHE_SECONDS", "300"))   # limits Bedrock spend
FLAT_RE = re.compile(r"\bF\d{2}\b")
_cache: dict[str, tuple[float, dict[str, Any]]] = {}

SYSTEM = (
    "You write a 3-bullet operations summary for an apartment building manager about GridGuard, "
    "a system that schedules storage water heaters (geysers) within a building power budget. "
    "Use ONLY the numbers in the FACTS JSON, copied exactly as given (you may drop trailing .0). "
    "Do not compute new numbers, percentages, savings, costs or projections. Do not invent facts. "
    "The data comes from a simulation of 50 flats. Never call it measured site data. "
    'Reply with JSON only: {"bullets": ["...", "...", "..."]}. Each bullet under 200 characters.'
)


def build_facts(summary: dict[str, Any], open_alerts: list[dict[str, Any]], budget_kw: float,
                ceiling_kw: float, tariff_inr_per_kwh: float | None) -> dict[str, Any]:
    f: dict[str, Any] = {"simulated_flats": 50, "planning_budget_kw": budget_kw, "ceiling_kw": ceiling_kw,
                         "seeded_mornings": summary.get("scenarios", 0), "open_fault_alerts": len(open_alerts)}
    for mode, m in summary.get("modes", {}).items():
        for k, v in m.items():
            if k != "runs":
                f[f"{mode}_{k}"] = v
        if tariff_inr_per_kwh:
            f[f"{mode}_energy_cost_inr_avg_estimate"] = round(m["kwh_avg"] * tariff_inr_per_kwh, 1)
    for k in ("peak_reduction_vs_unmanaged_pct", "peak_reduction_vs_timer_pct"):
        if k in summary:
            f[f"gridguard_{k}"] = summary[k]
    if tariff_inr_per_kwh:
        f["tariff_inr_per_kwh_assumed"] = tariff_inr_per_kwh
    if open_alerts:
        f["flats_with_open_alerts"] = sorted(a["flat_id"] for a in open_alerts)
    return f


# A number followed by a unit may only match a fact of that unit (so "40%" can't borrow "40 kWh").
UNIT_RE = re.compile(r"(-?\d+(?:\.\d+)?)\s*(%|kwh|kw|min(?:ute)?s?|inr|rs\.?)?", re.I)
UNIT_KEYS = {
    "%": lambda k: "pct" in k,
    "kwh": lambda k: "kwh" in k,
    "kw": lambda k: "_kw" in k and "kwh" not in k,
    "min": lambda k: "min" in k,
    "inr": lambda k: "inr" in k,
}
# Playbook: "no invented savings". Peak reduction is a computed fact; money/bill claims are not.
BANNED = re.compile(r"\b(sav(e|ed|es|ing|ings)|bills?|money|profit|guarantee[sd]?)\b", re.I)


def _unit(u: str | None) -> str | None:
    if not u:
        return None
    u = u.lower()
    if u.startswith("min"):
        return "min"
    if u.startswith("rs"):
        return "inr"
    return u


def _matches(x: float, a: float) -> bool:
    # exact figure (±0.05 for 1-decimal rounding) or the figure rounded to a whole number
    return abs(x - a) <= 0.051 or x == round(a)


def validate_bullets(bullets: Any, facts: dict[str, Any]) -> tuple[bool, str]:
    if not (isinstance(bullets, list) and len(bullets) == 3 and all(isinstance(b, str) for b in bullets)):
        return False, "expected exactly 3 string bullets"
    numeric = {k: float(v) for k, v in facts.items() if isinstance(v, (int, float)) and not isinstance(v, bool)}
    allow_money = any("inr" in k for k in numeric)
    for b in bullets:
        if not 10 <= len(b) <= 220:
            return False, "bullet length out of range"
        if BANNED.search(b) and not allow_money:
            return False, f"unsupported claim: {BANNED.search(b).group(0)!r}"
        for n, u in UNIT_RE.findall(FLAT_RE.sub("", b)):
            unit, x = _unit(u), float(n)
            pool = [a for k, a in numeric.items() if unit is None or UNIT_KEYS[unit](k)]
            if not any(_matches(x, a) for a in pool):
                return False, f"unsupported number {n}{u or ''}"
    return True, "ok"


def template_bullets(facts: dict[str, Any]) -> list[str]:
    def g(k, default="n/a"):
        return facts.get(k, default)

    if not facts.get("seeded_mornings"):
        b1 = "No benchmark results uploaded yet. Run the seeded-morning benchmark to populate metrics."
        b2 = f"Planning budget {g('planning_budget_kw')} kW; simulation ceiling {g('ceiling_kw')} kW."
    else:
        b1 = (f"Across {g('seeded_mornings')} seeded mornings, GridGuard peak averaged {g('gridguard_peak_kw_avg')} kW "
              f"vs {g('unmanaged_peak_kw_avg')} kW unmanaged and {g('timer_peak_kw_avg')} kW with individual timers "
              f"(worst {g('gridguard_peak_kw_worst')} kW vs {g('ceiling_kw')} kW ceiling).")
        b2 = (f"Hot water ready on time: GridGuard {g('gridguard_on_time_pct_avg')}%, unmanaged "
              f"{g('unmanaged_on_time_pct_avg')}%, timers {g('timer_on_time_pct_avg')}%. Minutes above limit "
              f"per morning: {g('gridguard_over_limit_min_avg')} vs {g('unmanaged_over_limit_min_avg')} unmanaged.")
    n = facts.get("open_fault_alerts", 0)
    b3 = (f"{n} suspected stuck-thermostat alert(s) open: {', '.join(facts.get('flats_with_open_alerts', []))}. "
          "Inspect these geysers." if n else "No suspected stuck-thermostat faults are open.")
    return [b1, b2, b3]


def _ask_bedrock(model_id: str, facts: dict[str, Any]) -> list[str]:
    resp = aws.client("bedrock-runtime").converse(
        modelId=model_id,
        system=[{"text": SYSTEM}],
        messages=[{"role": "user", "content": [{"text": "FACTS JSON:\n" + json.dumps(facts, sort_keys=True)}]}],
        inferenceConfig={"maxTokens": MAX_TOKENS, "temperature": 0},
    )
    text = "".join(c.get("text", "") for c in resp["output"]["message"]["content"])
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no JSON object in model output")
    return json.loads(m.group(0)).get("bullets")


def generate(facts: dict[str, Any]) -> dict[str, Any]:
    key = hashlib.sha256(json.dumps(facts, sort_keys=True).encode()).hexdigest()
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]

    model_id = os.environ.get("BEDROCK_MODEL_ID", "").strip()
    result: dict[str, Any]
    if not model_id:
        result = {"source": "template", "fallback_reason": "BEDROCK_MODEL_ID not set"}
    else:
        try:
            bullets = _ask_bedrock(model_id, facts)
            ok, why = validate_bullets(bullets, facts)
            result = ({"source": "bedrock", "model_id": model_id, "bullets": bullets} if ok
                      else {"source": "template", "fallback_reason": f"validation failed: {why}"})
        except Exception as exc:  # noqa: BLE001 — any Bedrock problem → deterministic fallback
            log.warning("bedrock unavailable: %s", exc)
            result = {"source": "template", "fallback_reason": f"bedrock error: {type(exc).__name__}"}
    if result["source"] == "template":
        result["bullets"] = template_bullets(facts)
    result["facts"] = facts
    _cache[key] = (time.monotonic(), result)
    return result
