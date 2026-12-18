"""Ingest Lambda — playbook slide 09, INGEST row:
Python simulator → AWS IoT Core (MQTT) → Lambda ingest (fault evaluation) → DynamoDB (Telemetry + TTL)

Two IoT rules invoke this function:
  gridguard/telemetry/+  → per-flat Telemetry (adds topic_flat_id)
  gridguard/building     → BuildingLoad (adds topic_kind = "building")   [Decision D3]

Per flat message:
  1. Validate against the data contract (invalid → logged + dropped, never retried).
  2. Store in Telemetry (pk flat_id, sk timestamp, TTL expires_at).
  3. Fault evaluation (gridguard_shared.fault) with the device's tank_l / rated_kw and the flat's
     requested target_c (max over its requests → conservative, no false alarms).   [Decision D1]
  4. Alert lifecycle in Alerts (one alert per fault episode):                       [Decision D2]
       suspected fault, none open → OPEN created (conditional put) · still faulty → OPEN updated ·
       geyser reports "idle" → OPEN moved to history as "resolved" (TTL 30 days).

Per building message:
  Store under flat_id = "BUILDING". If pump or uncontrolled load changed enough, ask the scheduler
  to replan now (playbook slide 03 #03 dynamic load balancing), instead of waiting for the 5-min tick.

Owner: Shanvi. Fault rule logic: gridguard_shared.fault (Manas).
"""
from __future__ import annotations

import json
import logging
import os
import time
from datetime import timedelta
from typing import Any

from gridguard_shared import aws
from gridguard_shared.contract import BUILDING_ID, Alert, BuildingLoad, ContractError, Telemetry, parse_utc
from gridguard_shared.fault import evaluate_stuck_thermostat

log = logging.getLogger()
log.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

TTL_DAYS = int(os.environ.get("TELEMETRY_TTL_DAYS", "7"))
ALERT_HISTORY_TTL_DAYS = 30
INLET_C = float(os.environ.get("DEFAULT_INLET_C", "12"))     # playbook slide 06, editable
TARGET_C = float(os.environ.get("DEFAULT_TARGET_C", "55"))   # used when a flat has no request
CACHE_SECONDS = int(os.environ.get("LOOKUP_CACHE_SECONDS", "60"))
REPLAN_DELTA_KW = float(os.environ.get("REPLAN_DELTA_KW", "2"))      # uncontrolled-load change
PUMP_DELTA_KW = float(os.environ.get("PUMP_DELTA_KW", "0.5"))        # pump on/off
INLET_DELTA_C = float(os.environ.get("INLET_DELTA_C", "2"))         # D8: inlet estimate change
OPEN_KEY = "OPEN"

_cache: dict[tuple[str, str], tuple[float, Any]] = {}


def set_fakes(**kwargs: Any) -> None:
    """Tests only."""
    aws.use_fakes(**kwargs)
    _cache.clear()


def _cached(kind: str, key: str, loader):
    """Per-container cache: 50 flats × frequent telemetry shouldn't mean 2 reads per message."""
    hit = _cache.get((kind, key))
    if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]
    value = loader()
    _cache[(kind, key)] = (time.monotonic(), value)
    return value


def _expires(ts: str, days: int) -> int:
    return int((parse_utc(ts, "timestamp") + timedelta(days=days)).timestamp())


def _load_target_c(flat_id: str) -> float:
    resp = aws.table("requests").query(
        KeyConditionExpression="flat_id = :f", ExpressionAttributeValues={":f": flat_id},
        ProjectionExpression="target_c",
    )
    targets = [float(i["target_c"]) for i in resp.get("Items", []) if i.get("target_c") is not None]
    return max(targets) if targets else TARGET_C


def _load_inlet_c() -> float:
    """D8 (P1 cold wave): the building's latest inlet estimate, else the configured inlet."""
    last = aws.latest_item("telemetry", "flat_id", BUILDING_ID)
    if last and last.get("inlet_c") is not None:
        return float(last["inlet_c"])
    return INLET_C


def _open_or_update_alert(t: Telemetry, threshold: float, reason: str) -> str:
    alert = Alert(flat_id=t.flat_id, type="suspected_stuck_thermostat", status="open",
                  opened_at=t.timestamp, last_seen=t.timestamp, energy_kwh=t.energy_kwh,
                  threshold_kwh=round(threshold, 3), kw=t.kw, message=reason)
    try:
        aws.table("alerts").put_item(Item=aws.to_ddb({**alert.to_dict(), "alert_key": OPEN_KEY}),
                                     ConditionExpression="attribute_not_exists(alert_key)")
        log.warning("GRIDGUARD_ALERT opened %s", json.dumps(alert.to_dict()))
        return "opened"
    except Exception as exc:  # noqa: BLE001 — only swallow the expected conditional failure
        if not aws.is_conditional_failure(exc):
            raise
    aws.table("alerts").update_item(
        Key={"flat_id": t.flat_id, "alert_key": OPEN_KEY},
        UpdateExpression="SET last_seen = :ts, energy_kwh = :e, kw = :kw",
        ExpressionAttributeValues=aws.to_ddb({":ts": t.timestamp, ":e": t.energy_kwh, ":kw": t.kw}),
    )
    return "updated"


def _resolve_alert(t: Telemetry) -> str | None:
    old = aws.table("alerts").delete_item(
        Key={"flat_id": t.flat_id, "alert_key": OPEN_KEY}, ReturnValues="ALL_OLD").get("Attributes")
    if not old:
        return None
    aws.table("alerts").put_item(Item=aws.to_ddb({
        **old, "alert_key": old["opened_at"], "status": "resolved",
        "resolved_at": t.timestamp, "expires_at": _expires(t.timestamp, ALERT_HISTORY_TTL_DAYS),
    }))
    log.info("GRIDGUARD_ALERT resolved flat=%s opened_at=%s", t.flat_id, old["opened_at"])
    return "resolved"


def process_flat(message: dict[str, Any]) -> dict[str, Any]:
    topic_flat = message.pop("topic_flat_id", None)
    t = Telemetry.from_dict(message)
    if topic_flat is not None and topic_flat != t.flat_id:
        raise ContractError(f"topic flat_id {topic_flat!r} != payload flat_id {t.flat_id!r}")

    device = _cached("device", t.flat_id,
                     lambda: aws.table("devices").get_item(Key={"flat_id": t.flat_id}).get("Item"))
    # D3: a geyser outside the plan (opted out, or a manual override) that starts drawing power is an
    # uncontrolled load rise → replan at once so scheduled geysers make room (pause eligible heating).
    uncontrolled = t.state == "override" or (device or {}).get("mode") == "opt_out"
    if uncontrolled and t.kw > 0:
        prev = aws.latest_item("telemetry", "flat_id", t.flat_id)
        if not prev or float(prev.get("kw", 0)) == 0:
            aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "building_load_change", "flat_id": t.flat_id})

    aws.table("telemetry").put_item(Item=aws.to_ddb({**t.to_dict(), "expires_at": _expires(t.timestamp, TTL_DAYS)}))
    result: dict[str, Any] = {"flat_id": t.flat_id, "stored": True, "alert": None}
    if not device:
        log.warning("telemetry for unregistered device %s; fault check skipped", t.flat_id)
        return result

    if t.state == "idle":
        result["alert"] = _resolve_alert(t)
        return result

    target_c = _cached("target", t.flat_id, lambda: _load_target_c(t.flat_id))
    fault = evaluate_stuck_thermostat(
        tank_l=float(device["tank_l"]), rated_kw=float(device["rated_kw"]),
        inlet_c=_cached("inlet", BUILDING_ID, _load_inlet_c),
        target_c=target_c, cycle_energy_kwh=t.energy_kwh, kw=t.kw, state=t.state)
    if fault.suspected:
        result["alert"] = _open_or_update_alert(t, fault.threshold_kwh, fault.reason)
    return result


def process_building(message: dict[str, Any]) -> dict[str, Any]:
    b = BuildingLoad.from_dict(message)
    prev = aws.latest_item("telemetry", "flat_id", BUILDING_ID)
    aws.table("telemetry").put_item(Item=aws.to_ddb(
        {"flat_id": BUILDING_ID, **b.to_dict(), "expires_at": _expires(b.timestamp, TTL_DAYS)}))

    replan = False
    if prev is None:
        replan = True
    elif b.timestamp > prev["timestamp"]:  # ignore late/out-of-order messages
        p = BuildingLoad.from_dict(aws.from_ddb(prev))
        inlet_now = b.inlet_c if b.inlet_c is not None else INLET_C
        inlet_before = p.inlet_c if p.inlet_c is not None else INLET_C
        replan = (abs(b.pump_kw - p.pump_kw) >= PUMP_DELTA_KW
                  or abs(b.uncontrolled_kw - p.uncontrolled_kw) >= REPLAN_DELTA_KW
                  or abs(inlet_now - inlet_before) >= INLET_DELTA_C)      # D8: cold wave → heating takes longer
    if replan:
        aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "building_load_change", "at": b.timestamp})
    return {"flat_id": BUILDING_ID, "stored": True, "alert": None, "replan": replan}


def process(message: dict[str, Any]) -> dict[str, Any]:
    if message.pop("topic_kind", None) == "building":
        return process_building(message)
    return process_flat(message)


def handler(event: Any, context: Any = None) -> dict[str, Any]:
    messages = event if isinstance(event, list) else [event]
    ok = rejected = opened = 0
    for msg in messages:
        try:
            opened += process(dict(msg))["alert"] == "opened"
            ok += 1
        except ContractError as exc:
            rejected += 1
            log.error("rejected message: %s | payload=%s", exc, json.dumps(msg, default=str)[:500])
    return {"ok": ok, "rejected": rejected, "alerts_opened": opened}
