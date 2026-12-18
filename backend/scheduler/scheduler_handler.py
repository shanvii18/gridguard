"""Scheduler Lambda — playbook slide 09, PLAN row:
EventBridge / API (requests, building load) → Scheduler Lambda (capacity allocation)
→ DynamoDB (plans) → IoT Core (versioned commands that devices cache for offline use)

Triggers (all async, payload {"reason": ...}):
  - EventBridge every 5 minutes             → "tick"
  - API after POST /requests                → "new_request"
  - Ingest when pump/base load jumps        → "building_load_change"  (safety event: may break the plan lock)
  - Admin POST /demo {"action": "replan"}   → "demo"
  Optional "resend": true (admin replan, cloud_reconnect): after replanning, every managed flat whose current
  plan is still valid gets that plan published again with its existing version (slide 09 "on reconnect
  reconcile"). A device that already holds it treats it as a duplicate; a device that restarted or missed
  commands while offline gets its plan back. Versions are not bumped, so nothing is replanned twice.

The allocation algorithm is Manas's `gridguard_shared.scheduler.plan_building`. This handler only
loads state, calls it, then versions, stores and publishes the result:
  1. claim the next version: conditional update Device.plan_version (old → old+1), so two concurrent
     runs can never publish conflicting plans for one flat;
  2. write Plan rows (pk flat_id, sk "{version:08d}#{start}", TTL 7 days);
  3. publish plan_command to gridguard/cmd/{flat_id} (devices reject versions lower than theirs).
Owner: Shanvi (wiring). Core: Manas.
"""
from __future__ import annotations

import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from gridguard_shared import aws, scheduler
from gridguard_shared.contract import (BUILDING_ID, BuildingLoad, ContractError, Device, Plan, Request,
                                       Telemetry, parse_utc, plan_command)

log = logging.getLogger()
log.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

PLAN_TTL_DAYS = 7
CORE = scheduler.plan_building   # tests replace this


def _now(event: dict[str, Any]) -> datetime:
    if event.get("now"):  # tests / replays
        return parse_utc(event["now"], "now")
    return datetime.now(timezone.utc).replace(microsecond=0)


def _parse_all(items, cls, label):
    out = []
    for i in items:
        try:
            out.append(cls.from_dict(aws.from_ddb(i)))
        except ContractError as exc:
            log.error("skipping invalid %s %s: %s", label, i, exc)
    return out


def load_state(now: datetime, reason: str) -> scheduler.SchedulerInput:
    devices = _parse_all(aws.scan_all("devices"), Device, "device")
    # Keep a one-off a while past its ready-by: a delayed flat is still owed hot water at its ETA
    # (scheduler.overdue_deadline). Older one-offs are dropped.
    oldest = now - timedelta(hours=scheduler.ETA_SEARCH_HOURS)
    requests = [r for r in _parse_all(aws.scan_all("requests"), Request, "request")
                if r.repeat_days or parse_utc(r.ready_by, "ready_by") >= oldest]
    b = aws.latest_item("telemetry", "flat_id", BUILDING_ID)
    building = BuildingLoad.from_dict(aws.from_ddb(b)) if b else None

    telemetry: dict[str, Telemetry] = {}
    current_plans: dict[str, list[Plan]] = {}
    for d in devices:
        t = aws.latest_item("telemetry", "flat_id", d.flat_id)
        if t:
            telemetry[d.flat_id] = Telemetry.from_dict(aws.from_ddb(t))
        rows = aws.table("plans").query(
            KeyConditionExpression="flat_id = :p", ExpressionAttributeValues={":p": d.flat_id},
            ScanIndexForward=False, Limit=scheduler.MAX_SEGMENTS + 2).get("Items", [])
        if rows:
            top = max(int(r["version"]) for r in rows)
            current_plans[d.flat_id] = sorted(
                (Plan.from_dict(aws.from_ddb(r)) for r in rows if int(r["version"]) == top), key=lambda p: p.start)
    return scheduler.SchedulerInput(now=scheduler.to_iso(now), reason=reason, devices=devices,
                                    requests=requests, building=building, telemetry=telemetry,
                                    current_plans=current_plans,
                                    # D8 (P1 cold wave): colder inlet → longer heating → earlier start
                                    **({"inlet_c": building.inlet_c} if building and building.inlet_c is not None else {}))


def _apply(flat_id: str, segments: list[scheduler.Segment], device: Device, issued_at: str,
           expires_at: int) -> int | None:
    if not segments or len(segments) > scheduler.MAX_SEGMENTS:
        raise ContractError(f"{flat_id}: core returned {len(segments)} segments (1..{scheduler.MAX_SEGMENTS})")
    version = device.plan_version + 1
    valid_until = max(s.end for s in segments)
    plans = [Plan.from_dict({"flat_id": flat_id, "start": s.start, "end": s.end, "version": version,
                             "valid_until": valid_until, "status": s.status}) for s in segments]
    try:
        aws.table("devices").update_item(
            Key={"flat_id": flat_id}, UpdateExpression="SET plan_version = :new",
            ConditionExpression="plan_version = :old",
            ExpressionAttributeValues={":new": version, ":old": device.plan_version})
    except Exception as exc:  # noqa: BLE001
        if aws.is_conditional_failure(exc):
            log.warning("%s: plan_version moved concurrently; skipping (next run will replan)", flat_id)
            return None
        raise
    for p in plans:
        aws.table("plans").put_item(Item=aws.to_ddb({**p.to_dict(), "plan_key": p.sort_key,
                                                     "expires_at": expires_at}))
    aws.publish(f"gridguard/cmd/{flat_id}", plan_command(flat_id, version, valid_until, plans, issued_at, device.mode))
    return version


def handler(event: dict[str, Any] | None = None, context: Any = None) -> dict[str, Any]:
    event = event or {}
    reason = event.get("reason") or ("tick" if event.get("source") == "aws.events" else "manual")
    if reason not in scheduler.REASONS:
        reason = "manual"
    now = _now(event)
    inp = load_state(now, reason)
    try:
        result = CORE(inp)
    except NotImplementedError as exc:
        log.warning("%s", exc)
        return {"status": "core_not_implemented", "reason": reason}

    by_flat = {d.flat_id: d for d in inp.devices}
    issued_at = scheduler.to_iso(now)
    expires_at = int((now + timedelta(days=PLAN_TTL_DAYS)).timestamp())
    published, skipped, errors = {}, [], []
    for flat_id, segments in result.items():
        device = by_flat.get(flat_id)
        if device is None or device.mode == "opt_out":
            skipped.append(flat_id)
            continue
        try:
            version = _apply(flat_id, segments, device, issued_at, expires_at)
        except ContractError as exc:
            log.error("invalid plan from core: %s", exc)
            errors.append(flat_id)
            continue
        if version is None:
            skipped.append(flat_id)
        else:
            published[flat_id] = version
    reissued = _reissue_after_mode_switch(inp, by_flat, result, published, issued_at, expires_at, now)
    resent = _resend_current(inp, by_flat, published, issued_at, now) if event.get("resend") else []
    log.info("replan reason=%s published=%d skipped=%d errors=%d resent=%d reissued=%d",
             reason, len(published), len(skipped), len(errors), len(resent), len(reissued))
    return {"status": "ok", "reason": reason, "published": published, "skipped": skipped, "errors": errors,
            "resent": resent, "reissued": reissued}


def _reissue_after_mode_switch(inp: scheduler.SchedulerInput, by_flat: dict[str, Device], result: dict,
                               published: dict[str, int], issued_at: str, expires_at: int, now: datetime) -> list[str]:
    """D6: POST /my-device sends the device a NEWER version with no segments. If the core then keeps the same plan
    (nothing changed for it), the device would sit on that empty command and never heat, and the old version can't
    be resent (the device rejects it as stale). So re-issue the still-valid current plan under a new version.
    Seen live on Dec 18: F07 opt-out → opt-in left plan_version 5 on the device and plan v3 in the table."""
    out = []
    for flat_id, plans in sorted(inp.current_plans.items()):
        device = by_flat.get(flat_id)
        if flat_id in result or not plans or device is None or device.mode == "opt_out" \
                or device.plan_version <= plans[0].version:
            continue
        segs = [scheduler.Segment(p.start, p.end, p.status) for p in plans if p.status != "cancelled"]
        if not segs or parse_utc(max(s.end for s in segs), "end") <= now:
            continue
        try:
            version = _apply(flat_id, segs, device, issued_at, expires_at)
        except ContractError as exc:
            log.error("reissue %s: %s", flat_id, exc)
            continue
        if version is not None:
            published[flat_id] = version
            out.append(flat_id)
    return out


def _resend_current(inp: scheduler.SchedulerInput, by_flat: dict[str, Device], published: dict[str, int],
                    issued_at: str, now: datetime) -> list[str]:
    """Publish each managed flat's current, still-valid plan again (same version). Returns the flats."""
    out = []
    for flat_id, plans in sorted(inp.current_plans.items()):
        device = by_flat.get(flat_id)
        if flat_id in published or not plans or device is None or device.mode == "opt_out":
            continue
        valid_until = max(p.valid_until for p in plans)
        if parse_utc(valid_until, "valid_until") <= now:
            continue
        aws.publish(f"gridguard/cmd/{flat_id}",
                    plan_command(flat_id, plans[0].version, valid_until, plans, issued_at, device.mode))
        out.append(flat_id)
    return out
