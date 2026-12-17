"""Ingest Lambda — playbook slide 09, INGEST row:
Python simulator → AWS IoT Core (MQTT) → Lambda ingest (fault evaluation) → DynamoDB (Telemetry + TTL)

Trigger: IoT rule  SELECT *, topic(3) AS topic_flat_id FROM 'gridguard/telemetry/+'

Per message:
  1. Validate against the data contract (invalid → logged + dropped, never retried).
  2. Store in Telemetry (pk flat_id, sk timestamp, TTL expires_at).
  3. Fault evaluation (gridguard_shared.fault) using the device's tank_l / rated_kw and the
     flat's requested target_c (max over its requests → conservative, no false alarms).
  4. Alert lifecycle in the Alerts table (one alert per fault episode, no duplicates):
       - suspected fault, no open alert  → OPEN item created (conditional put)
       - suspected fault, alert open     → OPEN item updated (last_seen, energy_kwh, kw)
       - geyser reports "idle"           → OPEN item moved to history as "resolved" (TTL 30 days)
     The admin dashboard reads open alerts via GET /metrics (admin).

Owner: Shanvi. Fault rule logic: gridguard_shared.fault (Manas).
"""
from __future__ import annotations

import json
import logging
import os
import time
from datetime import timedelta
from decimal import Decimal
from typing import Any

from gridguard_shared.contract import Alert, ContractError, Telemetry, parse_utc
from gridguard_shared.fault import evaluate_stuck_thermostat

log = logging.getLogger()
log.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

TTL_DAYS = int(os.environ.get("TELEMETRY_TTL_DAYS", "7"))
ALERT_HISTORY_TTL_DAYS = 30
INLET_C = float(os.environ.get("DEFAULT_INLET_C", "12"))     # playbook slide 06, editable
TARGET_C = float(os.environ.get("DEFAULT_TARGET_C", "55"))   # used when a flat has no request
CACHE_SECONDS = int(os.environ.get("LOOKUP_CACHE_SECONDS", "60"))
OPEN_KEY = "OPEN"

_TABLE_ENV = {"telemetry": "TABLE_TELEMETRY", "devices": "TABLE_DEVICES",
              "requests": "TABLE_REQUESTS", "alerts": "TABLE_ALERTS"}
_tables: dict[str, Any] = {}
_cache: dict[tuple[str, str], tuple[float, Any]] = {}


def _table(name: str):
    """Lazily create boto3 Table objects (tests inject fakes via set_tables)."""
    if name not in _tables:
        import boto3  # provided by the Lambda runtime
        _tables[name] = boto3.resource("dynamodb").Table(os.environ[_TABLE_ENV[name]])
    return _tables[name]


def set_tables(**tables: Any) -> None:
    _tables.clear()
    _tables.update(tables)
    _cache.clear()


def _cached(kind: str, flat_id: str, loader):
    """Per-container cache: 50 flats × frequent telemetry shouldn't mean 2 reads per message."""
    hit = _cache.get((kind, flat_id))
    if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]
    value = loader()
    _cache[(kind, flat_id)] = (time.monotonic(), value)
    return value


def _ddb(item: dict[str, Any]) -> dict[str, Any]:
    """DynamoDB rejects float; convert to Decimal."""
    return {k: Decimal(str(v)) if isinstance(v, float) else v for k, v in item.items()}


def _is_conditional_failure(exc: Exception) -> bool:
    return getattr(exc, "response", {}).get("Error", {}).get("Code") == "ConditionalCheckFailedException"


def _load_device(flat_id: str):
    return _table("devices").get_item(Key={"flat_id": flat_id}).get("Item")


def _load_target_c(flat_id: str) -> float:
    resp = _table("requests").query(
        KeyConditionExpression="flat_id = :f",
        ExpressionAttributeValues={":f": flat_id},
        ProjectionExpression="target_c",
    )
    targets = [float(i["target_c"]) for i in resp.get("Items", []) if i.get("target_c") is not None]
    return max(targets) if targets else TARGET_C


def _open_or_update_alert(t: Telemetry, threshold: float, reason: str) -> str:
    alert = Alert(flat_id=t.flat_id, type="suspected_stuck_thermostat", status="open",
                  opened_at=t.timestamp, last_seen=t.timestamp, energy_kwh=t.energy_kwh,
                  threshold_kwh=round(threshold, 3), kw=t.kw, message=reason)
    try:
        _table("alerts").put_item(
            Item=_ddb({**alert.to_dict(), "alert_key": OPEN_KEY}),
            ConditionExpression="attribute_not_exists(alert_key)",
        )
        log.warning("GRIDGUARD_ALERT opened %s", json.dumps(alert.to_dict()))
        return "opened"
    except Exception as exc:  # noqa: BLE001 — only swallow the expected conditional failure
        if not _is_conditional_failure(exc):
            raise
    _table("alerts").update_item(
        Key={"flat_id": t.flat_id, "alert_key": OPEN_KEY},
        UpdateExpression="SET last_seen = :ts, energy_kwh = :e, kw = :kw",
        ExpressionAttributeValues=_ddb({":ts": t.timestamp, ":e": t.energy_kwh, ":kw": t.kw}),
    )
    return "updated"


def _resolve_alert(t: Telemetry) -> str | None:
    old = _table("alerts").delete_item(
        Key={"flat_id": t.flat_id, "alert_key": OPEN_KEY}, ReturnValues="ALL_OLD"
    ).get("Attributes")
    if not old:
        return None
    expires_at = int((parse_utc(t.timestamp, "timestamp") + timedelta(days=ALERT_HISTORY_TTL_DAYS)).timestamp())
    _table("alerts").put_item(Item=_ddb({
        **old, "alert_key": old["opened_at"], "status": "resolved",
        "resolved_at": t.timestamp, "expires_at": expires_at,
    }))
    log.info("GRIDGUARD_ALERT resolved flat=%s opened_at=%s", t.flat_id, old["opened_at"])
    return "resolved"


def process(message: dict[str, Any]) -> dict[str, Any]:
    topic_flat = message.pop("topic_flat_id", None)
    t = Telemetry.from_dict(message)
    if topic_flat is not None and topic_flat != t.flat_id:
        raise ContractError(f"topic flat_id {topic_flat!r} != payload flat_id {t.flat_id!r}")

    expires_at = int((parse_utc(t.timestamp, "timestamp") + timedelta(days=TTL_DAYS)).timestamp())
    _table("telemetry").put_item(Item=_ddb({**t.to_dict(), "expires_at": expires_at}))
    result: dict[str, Any] = {"flat_id": t.flat_id, "stored": True, "alert": None}

    device = _cached("device", t.flat_id, lambda: _load_device(t.flat_id))
    if not device:
        log.warning("telemetry for unregistered device %s; fault check skipped", t.flat_id)
        return result

    if t.state == "idle":
        result["alert"] = _resolve_alert(t)
        return result

    target_c = _cached("target", t.flat_id, lambda: _load_target_c(t.flat_id))
    fault = evaluate_stuck_thermostat(
        tank_l=float(device["tank_l"]), rated_kw=float(device["rated_kw"]),
        inlet_c=INLET_C, target_c=target_c,
        cycle_energy_kwh=t.energy_kwh, kw=t.kw, state=t.state,
    )
    if fault.suspected:
        result["alert"] = _open_or_update_alert(t, fault.threshold_kwh, fault.reason)
    return result


def handler(event: Any, context: Any = None) -> dict[str, Any]:
    messages = event if isinstance(event, list) else [event]
    ok = rejected = opened = 0
    for msg in messages:
        try:
            opened += process(dict(msg))["alert"] == "opened"
            ok += 1
        except ContractError as exc:
            rejected += 1
            log.error("rejected telemetry: %s | payload=%s", exc, json.dumps(msg, default=str)[:500])
    return {"ok": ok, "rejected": rejected, "alerts_opened": opened}
