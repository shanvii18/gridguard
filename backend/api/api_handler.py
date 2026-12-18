"""API Lambda — playbook slide 09 VIEW row + slide 10 API/auth:
React + Amplify → API Gateway (HTTP API, Cognito JWT, throttled) → API Lambda → Amazon Bedrock

Routes (the playbook's four):
  POST /requests   resident: own flat only · admin: any flat_id     → stores Request, triggers replan
  GET  /my-plan    resident: own flat · admin: ?flat_id=F07         → plan, ETA, live status, heating estimate
  GET  /metrics    everyone: limits, building headroom, benchmark summary (aggregate only)
                   admin adds: open alerts, 50-flat digital twin, 2-h load trace; ?report=1 → Bedrock report
  POST /demo       admin only: {"action": ..., "flat_id"?}          → gridguard/demo (simulator) or replan
Onboarding (Decision D5, see residents.py): GET/POST /residents, admin only.
Opt-in (Decision D6): POST /my-device {mode} → device mode + command to the geyser + replan.

Auth: Cognito ID token. Groups claim `cognito:groups` ∈ {admin, resident}; residents carry
`custom:flat_id` (set by the admin, not editable by the user). Role-based privacy (playbook #12):
residents never receive another flat's data.
Owner: Shanvi.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
from datetime import timedelta
from typing import Any

import metrics_view as mv
import report
import residents
from gridguard_shared import aws
from gridguard_shared.contract import (BUILDING_ID, DEMO_ACTIONS, DEMO_ACTIONS_NEED_FLAT, DEVICE_MODES, FLAT_ID_RE,
                                       BuildingLoad, ContractError, Device, Request, parse_utc, plan_command)
from gridguard_shared.fault import threshold_kwh
from gridguard_shared.physics import heating_time_s, ideal_energy_kwh, DEFAULT_LOSS_FACTOR
from gridguard_shared.scheduler import CEILING_KW, MAX_SEGMENTS, PLANNING_BUDGET_KW, next_deadline, to_iso

log = logging.getLogger()
log.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

INLET_C = float(os.environ.get("DEFAULT_INLET_C", "12"))
URGENT_MAX_HOURS = 3       # P1 urgent hot water window
COLD_WAVE_DELTA_C = 3.0   # D8: inlet at least this much colder than configured counts as a cold wave
DEFAULT_TARGET_C = float(os.environ.get("DEFAULT_TARGET_C", "55"))
MAX_ACTIVE_REQUESTS = int(os.environ.get("MAX_ACTIVE_REQUESTS_PER_FLAT", "5"))
MAX_BODY_BYTES = 4096
TRACE_HOURS = 2
TARIFF = float(os.environ["TARIFF_INR_PER_KWH"]) if os.environ.get("TARIFF_INR_PER_KWH") else None


class HttpError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


def _resp(status: int, body: Any) -> dict[str, Any]:
    return {"statusCode": status, "headers": {"content-type": "application/json", "cache-control": "no-store"},
            "body": json.dumps(body, default=str)}


# ---------- auth ----------
def principal(event: dict[str, Any]) -> dict[str, Any]:
    claims = (event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}) or {}).get("claims") or {}
    if not claims:
        raise HttpError(401, "unauthenticated")
    raw = claims.get("cognito:groups", "")
    groups = set(raw if isinstance(raw, list) else re.split(r"[\s,\[\]]+", str(raw))) - {""}
    if "admin" in groups:
        return {"role": "admin", "flat_id": None}
    flat = claims.get("custom:flat_id")
    if "resident" in groups and isinstance(flat, str) and FLAT_ID_RE.match(flat):
        return {"role": "resident", "flat_id": flat}
    raise HttpError(403, "user is not an admin or a resident with an assigned flat")


def _require_admin(who: dict[str, Any]) -> None:
    if who["role"] != "admin":
        raise HttpError(403, "admin only")


def _body(event: dict[str, Any]) -> dict[str, Any]:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode()
    if len(raw.encode()) > MAX_BODY_BYTES:
        raise HttpError(413, "body too large")
    try:
        body = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HttpError(400, "body must be JSON") from exc
    if not isinstance(body, dict):
        raise HttpError(400, "body must be a JSON object")
    return body


def _query(event: dict[str, Any]) -> dict[str, str]:
    return event.get("queryStringParameters") or {}


def _target_flat(who: dict[str, Any], requested: str | None) -> str:
    if who["role"] == "resident":
        if requested not in (None, "", who["flat_id"]):
            raise HttpError(403, "residents can only access their own flat")
        return who["flat_id"]
    if not requested or not FLAT_ID_RE.match(requested):
        raise HttpError(400, "admin must pass a valid flat_id (F01..F50)")
    return requested


# ---------- data helpers ----------
def _device(flat_id: str) -> Device:
    item = aws.table("devices").get_item(Key={"flat_id": flat_id}).get("Item")
    if not item:
        raise HttpError(404, f"device {flat_id} is not registered")
    return Device.from_dict(aws.from_ddb(item))


def _active_requests(flat_id: str, now) -> list[dict[str, Any]]:
    items = aws.table("requests").query(KeyConditionExpression="flat_id = :p",
                                        ExpressionAttributeValues={":p": flat_id}).get("Items", [])
    return [aws.from_ddb(i) for i in items if i.get("repeat_days") or parse_utc(i["ready_by"], "ready_by") >= now]


def _latest_plan(flat_id: str) -> dict[str, Any] | None:
    rows = aws.table("plans").query(KeyConditionExpression="flat_id = :p", ExpressionAttributeValues={":p": flat_id},
                                    ScanIndexForward=False, Limit=MAX_SEGMENTS + 2).get("Items", [])
    if not rows:
        return None
    top = max(int(r["version"]) for r in rows)
    segs = sorted((aws.from_ddb(r) for r in rows if int(r["version"]) == top), key=lambda r: r["start"])
    infeasible = [s for s in segs if s["status"] == "infeasible"]
    return {"version": top, "valid_until": segs[0]["valid_until"],
            "segments": [{"start": s["start"], "end": s["end"], "status": s["status"]} for s in segs],
            "ready_at": segs[-1]["end"], "infeasible": bool(infeasible),
            "eta": infeasible[-1]["end"] if infeasible else None}


READY_HOLD_H = 3   # a finished plan counts as "hot water ready" for this long


def _twin_plan(plan: dict[str, Any] | None, now: datetime) -> dict[str, Any]:
    """Small plan summary for one twin window: next heating start, ready (all heating done), or ETA."""
    if not plan:
        return {"next": None, "ready": False, "eta": None}
    now_iso = to_iso(now)
    heat = [s for s in plan["segments"] if s["status"] in ("scheduled", "active", "done")]
    upcoming = [s["start"] for s in heat if s["start"] > now_iso]
    ended = bool(heat) and all(s["end"] <= now_iso for s in heat)
    ready = ended and not plan["infeasible"] and \
        parse_utc(heat[-1]["end"], "end") >= now - timedelta(hours=READY_HOLD_H)
    return {"next": min(upcoming) if upcoming else None, "ready": ready, "eta": plan["eta"]}


def _open_alerts() -> list[dict[str, Any]]:
    return [aws.from_ddb(a) for a in aws.scan_all("alerts") if a.get("alert_key") == "OPEN"]


def _building_now() -> dict[str, Any] | None:
    b = aws.latest_item("telemetry", "flat_id", BUILDING_ID)
    if not b:
        return None
    bl = BuildingLoad.from_dict(aws.from_ddb(b))
    inlet = bl.inlet_c if bl.inlet_c is not None else INLET_C
    return {**bl.to_dict(), "uncontrolled_kw": round(bl.uncontrolled_kw, 2),
            "headroom_kw": round(max(0.0, PLANNING_BUDGET_KW - bl.uncontrolled_kw), 2),
            # D8 (P1): inlet estimate in use, and whether it counts as a cold wave (approximate)
            "inlet_c": inlet, "cold_wave": inlet <= INLET_C - COLD_WAVE_DELTA_C}


def _inlet_now() -> float:
    b = aws.latest_item("telemetry", "flat_id", BUILDING_ID)
    return float(b["inlet_c"]) if b and b.get("inlet_c") is not None else INLET_C


# ---------- routes ----------
def post_requests(event, who):
    body = _body(event)
    flat_id = _target_flat(who, body.get("flat_id"))
    now = mv.utc_now()
    try:
        req = Request.from_dict({**body, "flat_id": flat_id, "request_id": None})   # server assigns the id
    except ContractError as exc:
        raise HttpError(400, str(exc)) from exc
    ready = parse_utc(req.ready_by, "ready_by")
    if not now + timedelta(minutes=5) <= ready <= now + timedelta(days=7):
        raise HttpError(400, "ready_by must be between 5 minutes and 7 days from now")
    device = _device(flat_id)
    if device.mode == "opt_out":
        raise HttpError(409, "this flat has opted out of GridGuard scheduling")
    if not req.repeat_days and device.away_at(ready):
        raise HttpError(409, "this flat is in vacation mode until then; end vacation mode first")
    active = _active_requests(flat_id, now)
    if len(active) >= MAX_ACTIVE_REQUESTS:
        raise HttpError(429, f"at most {MAX_ACTIVE_REQUESTS} active requests per flat")
    if req.priority == "urgent":
        # P1 urgent hot water: one-off only, one at a time, within the next 3 h. It goes first in line but
        # still only inside the 68 kW budget (never bypassed).
        if req.repeat_days:
            raise HttpError(400, "urgent hot water is for one-off requests, not routines")
        if ready > now + timedelta(hours=URGENT_MAX_HOURS):
            raise HttpError(400, f"urgent hot water must be needed within {URGENT_MAX_HOURS} hours")
        if any(a.get("priority") == "urgent" and not a.get("repeat_days") for a in active):
            raise HttpError(429, "this flat already has an urgent request")
    aws.table("requests").put_item(Item=aws.to_ddb(req.to_dict()))
    aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "new_request", "flat_id": flat_id})
    return _resp(201, {"request": req.to_dict(), "status": "scheduling"})


def remove_request(event, who):
    """Remove one saved time (one-off or routine). Residents: own flat only; admin: any flat.
    The scheduler then cancels what was planned for it."""
    body = _body(event)
    flat_id = _target_flat(who, body.get("flat_id"))
    request_id = body.get("request_id")
    if not isinstance(request_id, str) or not request_id or len(request_id) > 64:
        raise HttpError(400, "request_id is required")
    old = aws.table("requests").delete_item(Key={"flat_id": flat_id, "request_id": request_id},
                                            ReturnValues="ALL_OLD").get("Attributes")
    if not old:
        raise HttpError(404, "no such saved time for this flat")
    log.info("GRIDGUARD_REMOVE %s %s", flat_id, request_id)
    aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "new_request", "flat_id": flat_id})
    return _resp(200, {"removed": request_id, "status": "scheduling"})


def get_my_plan(event, who):
    flat_id = _target_flat(who, _query(event).get("flat_id"))
    now = mv.utc_now()
    device = _device(flat_id)
    # Each request with its NEXT ready time (a routine's stored ready_by can be a past occurrence), soonest first.
    requests = []
    for r in _active_requests(flat_id, now):
        nxt = next_deadline(Request.from_dict(r), now)
        requests.append({**r, "next_ready": to_iso(nxt) if nxt else None})
    requests.sort(key=lambda r: r["next_ready"] or "9999")
    t = aws.latest_item("telemetry", "flat_id", flat_id)
    alert = aws.table("alerts").get_item(Key={"flat_id": flat_id, "alert_key": "OPEN"}).get("Item")
    target = float(requests[0]["target_c"]) if requests else float(os.environ.get("DEFAULT_TARGET_C", "55"))
    inlet = _inlet_now()   # D8: a cold wave lengthens heating (approximate)
    estimate = {  # playbook #07 heating calculator, same equation as the scheduler
        "tank_l": device.tank_l, "rated_kw": device.rated_kw, "inlet_c": inlet, "target_c": target,
        "loss_factor": DEFAULT_LOSS_FACTOR,
        "minutes": round(heating_time_s(device.tank_l, inlet, target, device.rated_kw) / 60, 1),
        "kwh": round(ideal_energy_kwh(device.tank_l, inlet, target) * DEFAULT_LOSS_FACTOR, 2),
        "cold_wave": inlet <= INLET_C - COLD_WAVE_DELTA_C,
    }
    return _resp(200, {
        "flat_id": flat_id, "device": device.to_dict(), "plan": _latest_plan(flat_id), "requests": requests,
        "status": ({k: v for k, v in aws.from_ddb(t).items() if k != "expires_at"} if t else None),
        "alert": aws.from_ddb(alert) if alert else None, "heating_estimate": estimate,
    })


def get_metrics(event, who):
    now = mv.utc_now()
    summary = mv.summarize_benchmark(aws.from_ddb(aws.scan_all("metrics")))
    out: dict[str, Any] = {"generated_at": to_iso(now),
                           "limits": {"planning_budget_kw": PLANNING_BUDGET_KW, "ceiling_kw": CEILING_KW,
                                      "tariff_inr_per_kwh": TARIFF},
                           "building": _building_now(), "benchmark": summary}
    if who["role"] != "admin":
        return _resp(200, out)

    alerts = _open_alerts()
    alert_flats = {a["flat_id"] for a in alerts}
    since = now - timedelta(hours=TRACE_HOURS)
    since_iso = to_iso(since)
    devices = [Device.from_dict(aws.from_ddb(d)) for d in aws.scan_all("devices")]

    def rows_since(pk):
        return [aws.from_ddb(r) for r in aws.table("telemetry").query(
            KeyConditionExpression="flat_id = :p AND #t >= :since", ExpressionAttributeNames={"#t": "timestamp"},
            ExpressionAttributeValues={":p": pk, ":since": since_iso}).get("Items", [])]

    inlet = _inlet_now()
    flat_rows, twin, scheduled, unmanaged_kw = {}, [], [], 0.0
    for d in sorted(devices, key=lambda d: d.flat_id):
        rows = rows_since(d.flat_id)
        flat_rows[d.flat_id] = rows
        last = max(rows, key=lambda r: r["timestamp"]) if rows else None
        plan = _latest_plan(d.flat_id)
        twin.append({"flat_id": d.flat_id, "mode": d.mode, "plan_version": d.plan_version,
                     "away": d.away_at(now),
                     "tank_l": d.tank_l, "rated_kw": d.rated_kw,
                     "state": last["state"] if last else "no_data", "kw": last["kw"] if last else 0.0,
                     "last_seen": last["timestamp"] if last else None, "alert": d.flat_id in alert_flats,
                     # for the live fault demo: this cycle's energy vs the D1 threshold at the default target
                     "energy_kwh": last.get("energy_kwh", 0.0) if last else 0.0,
                     "threshold_kwh": round(threshold_kwh(d.tank_l, inlet, DEFAULT_TARGET_C), 2),
                     # for the twin colours: ready (heated, plan done), next start (blue line), ETA (delayed)
                     "plan": _twin_plan(plan, now)})
        if d.mode == "managed":
            scheduled += [(parse_utc(sg["start"], "start"), parse_utc(sg["end"], "end"), d.rated_kw)
                          for sg in (plan or {}).get("segments", []) if sg["status"] in ("scheduled", "active")]
        if last and (d.mode == "opt_out" or last["state"] == "override"):
            unmanaged_kw += float(last["kw"])
    trace = mv.load_trace(flat_rows, rows_since(BUILDING_ID), since, now)
    out.update(open_alerts=alerts, twin=twin, load_trace=trace,
               # P1 predictive overload (heuristic label): next 15 / 30 min
               forecast=mv.predict_overload(trace, scheduled, unmanaged_kw, now, PLANNING_BUDGET_KW))
    if _query(event).get("report") in ("1", "true"):
        out["report"] = report.generate(report.build_facts(summary, alerts, PLANNING_BUDGET_KW, CEILING_KW, TARIFF))
    return _resp(200, out)


def post_demo(event, who):
    _require_admin(who)
    body = _body(event)
    action, flat_id = body.get("action"), body.get("flat_id")
    if action not in DEMO_ACTIONS:
        raise HttpError(400, f"action must be one of {sorted(DEMO_ACTIONS)}")
    if action in DEMO_ACTIONS_NEED_FLAT and not (isinstance(flat_id, str) and FLAT_ID_RE.match(flat_id)):
        raise HttpError(400, f"{action} needs a valid flat_id")
    if action == "replan":
        aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "demo", "resend": True})
    else:
        msg = {"action": action, "issued_at": to_iso(mv.utc_now())}
        if action in DEMO_ACTIONS_NEED_FLAT:
            msg["flat_id"] = flat_id
        aws.publish("gridguard/demo", msg)
        if action == "cloud_reconnect":   # slide 09: on reconnect reconcile and replan
            aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "demo", "resend": True})
    return _resp(202, {"accepted": action})


def post_my_device(event, who):
    """Decision D6, playbook #09 opt-in: {mode: managed|opt_out, flat_id?}. Residents: own flat only.
    D9 (P2 vacation mode): {away_until: ISO UTC | null} sets or ends vacation mode."""
    body = _body(event)
    flat_id = _target_flat(who, body.get("flat_id"))
    if "away_until" in body and "mode" not in body:
        return _set_away(flat_id, body["away_until"])
    mode = body.get("mode")
    if mode not in DEVICE_MODES:
        raise HttpError(400, f"mode must be one of {sorted(DEVICE_MODES)}")
    device = _device(flat_id)
    if device.mode == mode:
        return _resp(200, {"flat_id": flat_id, "mode": mode, "changed": False})
    version = device.plan_version + 1
    try:
        aws.table("devices").update_item(
            Key={"flat_id": flat_id}, UpdateExpression="SET #m = :mode, plan_version = :new",
            ConditionExpression="plan_version = :old", ExpressionAttributeNames={"#m": "mode"},
            ExpressionAttributeValues={":mode": mode, ":new": version, ":old": device.plan_version})
    except Exception as exc:  # noqa: BLE001
        if aws.is_conditional_failure(exc):
            raise HttpError(409, "plan changed at the same moment; try again") from exc
        raise
    now = to_iso(mv.utc_now())
    # Tell the device at once (new version, no segments). Opted in → the scheduler sends a real plan next.
    aws.publish(f"gridguard/cmd/{flat_id}", plan_command(flat_id, version, now, [], now, mode))
    aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "new_request", "flat_id": flat_id})
    log.info("GRIDGUARD_MODE %s %s v%d", flat_id, mode, version)
    return _resp(200, {"flat_id": flat_id, "mode": mode, "changed": True, "plan_version": version})


VACATION_MAX_DAYS = 30


def _set_away(flat_id: str, away: Any):
    now = mv.utc_now()
    if away is not None:
        try:
            when = parse_utc(away, "away_until")
        except ContractError as exc:
            raise HttpError(400, str(exc)) from exc
        if not now < when <= now + timedelta(days=VACATION_MAX_DAYS):
            raise HttpError(400, f"away_until must be in the future and within {VACATION_MAX_DAYS} days")
    device = _device(flat_id)
    if away is None:
        aws.table("devices").update_item(Key={"flat_id": flat_id}, UpdateExpression="REMOVE away_until")
    else:
        aws.table("devices").update_item(Key={"flat_id": flat_id}, UpdateExpression="SET away_until = :a",
                                         ExpressionAttributeValues={":a": away})
    # The scheduler cancels what is planned while away and plans again after (routines resume by themselves).
    aws.invoke_async("SCHEDULER_FUNCTION_NAME", {"reason": "new_request", "flat_id": flat_id})
    log.info("GRIDGUARD_AWAY %s until %s", flat_id, away)
    return _resp(200, {"flat_id": flat_id, "away_until": away, "mode": device.mode})


def get_residents(event, who):
    _require_admin(who)
    return _resp(200, residents.list_residents())


def post_residents(event, who):
    _require_admin(who)
    try:
        status, body = residents.act(_body(event))
    except ValueError as exc:
        raise HttpError(400, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 — Cognito errors (unknown user etc.)
        name = getattr(exc, "response", {}).get("Error", {}).get("Code", "")
        if name == "UserNotFoundException":
            raise HttpError(404, "no such user") from exc
        raise
    log.info("GRIDGUARD_RESIDENT %s", json.dumps(body))
    return _resp(status, body)


ROUTES = {"POST /requests": post_requests, "POST /requests/remove": remove_request, "GET /my-plan": get_my_plan,
          "GET /metrics": get_metrics, "POST /demo": post_demo,
          "POST /my-device": post_my_device, "GET /residents": get_residents, "POST /residents": post_residents}


def handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    route = ROUTES.get(event.get("routeKey", ""))
    try:
        if route is None:
            raise HttpError(404, "not found")
        return route(event, principal(event))
    except HttpError as e:
        return _resp(e.status, {"error": e.message})
    except Exception:  # noqa: BLE001 — never leak internals to clients
        log.exception("unhandled error on %s", event.get("routeKey"))
        return _resp(500, {"error": "internal error"})
