import json
from datetime import datetime, timezone
from decimal import Decimal

import pytest

import api_handler as api
import metrics_view as mv
import report
from fakes import FakeBedrock, FakeIot, FakeLambda, all_tables, device
from gridguard_shared import aws

NOW = datetime(2026, 12, 18, 1, 0, tzinfo=timezone.utc)   # 06:30 IST


def ev(route, who=None, body=None, qs=None):
    claims = {"admin": {"cognito:groups": "[admin]"},
              "f01": {"cognito:groups": "[resident]", "custom:flat_id": "F01"},
              "nogroup": {"custom:flat_id": "F01"}}.get(who)
    e = {"routeKey": route, "queryStringParameters": qs,
         "requestContext": {"authorizer": {"jwt": {"claims": claims}}} if claims else {}}
    if body is not None:
        e["body"] = json.dumps(body)
    return e


def call(*a, **kw):
    r = api.handler(ev(*a, **kw))
    return r["statusCode"], json.loads(r["body"])


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("SCHEDULER_FUNCTION_NAME", "gridguard-dev-scheduler")
    monkeypatch.setattr(mv, "utc_now", lambda: NOW)
    report._cache.clear()
    t = all_tables(devices=[device("F01"), device("F02", tank_l=25), device("F03", mode="opt_out")])
    lam, iot = FakeLambda(), FakeIot()
    aws.use_fakes(tables=t, lambda_client=lam, iot_client=iot)
    return t, lam, iot


REQ = {"ready_by": "2026-12-18T02:30:00Z", "target_c": 55, "repeat_days": ["mon", "fri"]}


# ---- auth ----
def test_auth_required_and_roles(env):
    assert call("GET /metrics")[0] == 401
    assert call("GET /metrics", "nogroup")[0] == 403
    assert call("GET /nope", "admin")[0] == 404


# ---- POST /requests ----
def test_resident_creates_request_for_own_flat(env):
    t, lam, _ = env
    code, body = call("POST /requests", "f01", REQ)
    assert code == 201 and body["request"]["flat_id"] == "F01" and body["request"]["repeat_days"] == ["mon", "fri"]
    assert len(t["requests"].items) == 1
    assert lam.invocations[0]["payload"] == {"reason": "new_request", "flat_id": "F01"}


@pytest.mark.parametrize("who,body,status", [
    ("f01", {**REQ, "flat_id": "F02"}, 403),                          # other flat
    ("f01", {**REQ, "ready_by": "2026-12-18T00:30:00Z"}, 400),        # in the past
    ("f01", {**REQ, "ready_by": "2026-12-18T08:00:00+05:30"}, 400),   # must be UTC
    ("f01", {**REQ, "ready_by": "2026-12-30T02:30:00Z"}, 400),        # > 7 days
    ("f01", {**REQ, "target_c": 90}, 400),
    ("admin", REQ, 400),                                               # admin must name a flat
    ("admin", {**REQ, "flat_id": "F03"}, 409),                         # opted out
    ("admin", {**REQ, "flat_id": "F09"}, 404),                         # unregistered
])
def test_request_validation(env, who, body, status):
    assert call("POST /requests", who, body)[0] == status


def test_request_limit_and_bad_json(env):
    for _ in range(api.MAX_ACTIVE_REQUESTS):
        assert call("POST /requests", "f01", REQ)[0] == 201
    assert call("POST /requests", "f01", REQ)[0] == 429
    e = ev("POST /requests", "f01")
    e["body"] = "{not json"
    assert api.handler(e)["statusCode"] == 400


# ---- GET /my-plan ----
def test_my_plan_latest_version_estimate_and_privacy(env):
    t, _, _ = env
    for v, start, end in ((1, "2026-12-18T01:30:00Z", "2026-12-18T02:00:00Z"),
                          (2, "2026-12-18T01:20:00Z", "2026-12-18T01:35:00Z"),
                          (2, "2026-12-18T01:45:00Z", "2026-12-18T02:00:00Z")):
        t["plans"].put_item(Item={"flat_id": "F01", "plan_key": f"{v:08d}#{start}", "start": start, "end": end,
                                  "version": Decimal(v), "valid_until": "2026-12-18T02:00:00Z", "status": "scheduled"})
    t["telemetry"].put_item(Item={"flat_id": "F01", "timestamp": "2026-12-18T00:55:00Z", "kw": Decimal(0),
                                  "state": "queued", "energy_kwh": Decimal(0), "source": "simulator"})
    code, body = call("GET /my-plan", "f01")
    assert code == 200 and body["plan"]["version"] == 2 and len(body["plan"]["segments"]) == 2
    assert body["plan"]["ready_at"] == "2026-12-18T02:00:00Z" and body["plan"]["eta"] is None
    assert body["status"]["state"] == "queued" and body["heating_estimate"]["minutes"] == 28.1   # slide 06
    assert call("GET /my-plan", "f01", qs={"flat_id": "F02"})[0] == 403
    assert call("GET /my-plan", "admin", qs={"flat_id": "F02"})[1]["heating_estimate"]["minutes"] == 46.9


def test_my_plan_infeasible_shows_eta(env):
    t, _, _ = env
    t["plans"].put_item(Item={"flat_id": "F01", "plan_key": "00000001#x", "start": "2026-12-18T02:30:00Z",
                              "end": "2026-12-18T03:00:00Z", "version": Decimal(1),
                              "valid_until": "2026-12-18T03:00:00Z", "status": "infeasible"})
    plan = call("GET /my-plan", "f01")[1]["plan"]
    assert plan["infeasible"] and plan["eta"] == "2026-12-18T03:00:00Z"


def test_load_trace_never_invents_load_after_simulator_stops():
    # 17 geysers + base measured in the 00:25 bucket; the simulator stops at 00:29 → nothing in the 00:30 bucket
    since, until = datetime(2026, 12, 18, 0, 25, tzinfo=timezone.utc), datetime(2026, 12, 18, 0, 32, tzinfo=timezone.utc)
    flats = {f"F{i:02d}": [{"timestamp": "2026-12-18T00:29:00Z", "kw": 2.0}] for i in range(1, 18)}
    building = [{"timestamp": "2026-12-18T00:29:00Z", "base_kw": 21.5, "pump_kw": 0.0, "other_kw": 0.0}]
    first, last = mv.load_trace(flats, building, since, until)
    assert first["total_kw"] == 55.5 and first["geysers_kw"] == 34.0
    assert last["t"] == "2026-12-18T00:30:00Z" and last["total_kw"] is None and last["base_kw"] is None


# ---- GET /metrics ----
def _seed_metrics(t):
    for i in range(4):
        for mode, peak, on in (("unmanaged", 90 + i, 100), ("timer", 84, 100), ("gridguard", 66, 97.5)):
            t["metrics"].put_item(Item={"scenario_id": f"s{i}", "mode": mode, "peak_kw": Decimal(str(peak)),
                                        "over_limit_min": Decimal(30 if mode != "gridguard" else 0),
                                        "on_time_pct": Decimal(str(on)), "kwh": Decimal(40)})


def _seed_live(t):
    t["telemetry"].put_item(Item={"flat_id": "BUILDING", "timestamp": "2026-12-18T00:50:00Z", "base_kw": Decimal(30),
                                  "pump_kw": Decimal(5), "other_kw": Decimal(0), "source": "simulator"})
    for flat, ts, kw in (("F01", "2026-12-18T00:50:00Z", 2), ("F02", "2026-12-18T00:52:00Z", 2),
                         ("F01", "2026-12-18T00:55:00Z", 0)):
        t["telemetry"].put_item(Item={"flat_id": flat, "timestamp": ts, "kw": Decimal(kw), "state": "heating",
                                      "energy_kwh": Decimal("0.5"), "source": "simulator"})
    t["alerts"].put_item(Item={"flat_id": "F02", "alert_key": "OPEN", "type": "suspected_stuck_thermostat",
                               "status": "open", "opened_at": "2026-12-18T00:52:00Z"})


def test_metrics_resident_gets_aggregate_only(env):
    t, _, _ = env
    _seed_metrics(t), _seed_live(t)
    code, body = call("GET /metrics", "f01")
    assert code == 200 and "twin" not in body and "open_alerts" not in body and "load_trace" not in body
    assert body["building"]["headroom_kw"] == 33.0
    b = body["benchmark"]
    assert b["scenarios"] == 4 and b["modes"]["unmanaged"]["peak_kw_avg"] == 91.5
    assert b["peak_reduction_vs_unmanaged_pct"] == 27.9


def test_metrics_admin_twin_trace_alerts(env):
    t, _, _ = env
    _seed_metrics(t), _seed_live(t)
    body = call("GET /metrics", "admin")[1]
    twin = {x["flat_id"]: x for x in body["twin"]}
    assert twin["F01"]["kw"] == 0 and twin["F02"]["alert"] and twin["F03"]["state"] == "no_data"
    assert [a["flat_id"] for a in body["open_alerts"]] == ["F02"]
    bucket = next(x for x in body["load_trace"] if x["t"] == "2026-12-18T00:50:00Z")
    assert bucket == {"t": "2026-12-18T00:50:00Z", "geysers_kw": 4.0, "base_kw": 30.0, "pump_kw": 5.0,
                      "other_kw": 0.0, "total_kw": 39.0}
    assert "report" not in body


def test_report_template_when_no_model(env, monkeypatch):
    t, _, _ = env
    _seed_metrics(t)
    monkeypatch.delenv("BEDROCK_MODEL_ID", raising=False)
    rep = call("GET /metrics", "admin", qs={"report": "1"})[1]["report"]
    assert rep["source"] == "template" and len(rep["bullets"]) == 3 and "66.0 kW" in rep["bullets"][0]


def test_report_bedrock_valid_then_cached(env, monkeypatch):
    t, lam, iot = env
    _seed_metrics(t)
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    br = FakeBedrock(json.dumps({"bullets": [
        "GridGuard kept the average peak at 66 kW vs 91.5 kW unmanaged, 27.9% lower.",
        "On-time hot water averaged 97.5% across 4 seeded mornings.",
        "No suspected thermostat faults are open right now."]}))
    aws.use_fakes(tables=t, lambda_client=lam, iot_client=iot, bedrock_client=br)
    rep = call("GET /metrics", "admin", qs={"report": "1"})[1]["report"]
    assert rep["source"] == "bedrock"
    call("GET /metrics", "admin", qs={"report": "1"})
    assert br.calls == 1   # cached


@pytest.mark.parametrize("text", [
    json.dumps({"bullets": ["GridGuard saved 40% on electricity bills this month for everyone.", "b" * 20, "c" * 20]}),
    json.dumps({"bullets": ["only one bullet here"]}),
    "I cannot help with that.",
])
def test_report_bedrock_invalid_falls_back(env, monkeypatch, text):
    t, lam, iot = env
    _seed_metrics(t)
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    aws.use_fakes(tables=t, lambda_client=lam, iot_client=iot, bedrock_client=FakeBedrock(text))
    rep = call("GET /metrics", "admin", qs={"report": "1"})[1]["report"]
    assert rep["source"] == "template" and rep["fallback_reason"]


def test_report_bedrock_error_falls_back(env, monkeypatch):
    t, lam, iot = env
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    aws.use_fakes(tables=t, lambda_client=lam, iot_client=iot, bedrock_client=FakeBedrock(error=RuntimeError("x")))
    rep = call("GET /metrics", "admin", qs={"report": "1"})[1]["report"]
    assert rep["source"] == "template" and "No benchmark results" in rep["bullets"][0]


# ---- POST /demo ----
def test_demo_admin_only_and_publishes(env):
    _, lam, iot = env
    assert call("POST /demo", "f01", {"action": "pump_on"})[0] == 403
    assert call("POST /demo", "admin", {"action": "explode"})[0] == 400
    assert call("POST /demo", "admin", {"action": "inject_fault"})[0] == 400
    assert call("POST /demo", "admin", {"action": "inject_fault", "flat_id": "F07"})[0] == 202
    assert iot.published[-1]["topic"] == "gridguard/demo" and iot.published[-1]["payload"]["flat_id"] == "F07"
    assert call("POST /demo", "admin", {"action": "replan"})[0] == 202
    assert lam.invocations[-1]["payload"] == {"reason": "demo", "resend": True}


@pytest.mark.parametrize("bullet,ok", [
    ("GridGuard peak averaged 66 kW vs 91.5 kW unmanaged.", True),
    ("Peak was 27.9% lower than unmanaged across 4 seeded mornings.", True),
    ("Peak was 40% lower than unmanaged.", False),          # 40 exists only as kWh → unit mismatch
    ("Average energy 40 kWh per morning.", True),
    ("Average energy 66 kWh per morning.", False),          # 66 is a kW fact, not kWh
    ("Residents saved money on bills thanks to GridGuard.", False),
    ("Flat F07 shows 0 minutes above the limit.", True),     # flat ids ignored; 0 = over_limit_min
])
def test_report_validator_unit_aware(bullet, ok):
    t = all_tables()
    _seed_metrics(t)
    facts = report.build_facts(mv.summarize_benchmark(aws.from_ddb(list(t["metrics"].items.values()))), [],
                               68.0, 72.0, None)
    good = [bullet, "No suspected stuck-thermostat faults are open.", "Planning budget is 68 kW."]
    assert report.validate_bullets(good, facts)[0] is ok


# ---- D6 opt-in / opt-out ----
def test_opt_out_then_back_in(env):
    t, lam, iot = env
    s, b = call("POST /my-device", "f01", body={"mode": "opt_out"})
    assert s == 200 and b["changed"] and b["plan_version"] == 1
    assert t["devices"].items[("F01", None)]["mode"] == "opt_out"
    topic, msg = iot.published[-1]["topic"], iot.published[-1]["payload"]
    assert topic == "gridguard/cmd/F01" and msg["mode"] == "opt_out" and msg["segments"] == [] and msg["version"] == 1
    assert call("POST /requests", "f01", body=REQ)[0] == 409          # opted out → no scheduling
    s, b = call("POST /my-device", "f01", body={"mode": "managed"})
    assert s == 200 and b["plan_version"] == 2 and lam.invocations


def test_opt_in_privacy_and_validation(env):
    assert call("POST /my-device", "f01", body={"mode": "opt_out", "flat_id": "F02"})[0] == 403
    assert call("POST /my-device", "f01", body={"mode": "off"})[0] == 400
    assert call("POST /my-device", "admin", body={"mode": "opt_out"})[0] == 400       # admin must name a flat
    s, b = call("POST /my-device", "admin", body={"mode": "managed", "flat_id": "F01"})
    assert s == 200 and b["changed"] is False


def test_twin_plan_summary_ready_next_and_eta(env):
    # NOW = 01:00Z. F01 finished heating at 00:40 → ready (green); F02 starts at 01:20 → next (blue line);
    # F03 is infeasible with ETA 02:30 (delayed).
    t, _, _ = env
    def put(flat, start, end, status, v=1):
        t["plans"].put_item(Item={"flat_id": flat, "plan_key": f"{v:08d}#{start}", "start": start, "end": end,
                                  "version": Decimal(v), "valid_until": end, "status": status})
    put("F01", "2026-12-18T00:10:00Z", "2026-12-18T00:40:00Z", "scheduled")
    put("F02", "2026-12-18T01:20:00Z", "2026-12-18T01:50:00Z", "scheduled")
    put("F03", "2026-12-18T02:00:00Z", "2026-12-18T02:30:00Z", "infeasible")
    _seed_live(t)
    twin = {x["flat_id"]: x["plan"] for x in call("GET /metrics", "admin")[1]["twin"]}
    assert twin["F01"] == {"next": None, "ready": True, "eta": None}
    assert twin["F02"] == {"next": "2026-12-18T01:20:00Z", "ready": False, "eta": None}
    assert twin["F03"]["eta"] == "2026-12-18T02:30:00Z" and not twin["F03"]["ready"]


def test_twin_plan_summary_without_plan(env):
    t, _, _ = env
    _seed_live(t)
    assert all(x["plan"] == {"next": None, "ready": False, "eta": None}
               for x in call("GET /metrics", "admin")[1]["twin"])


def test_my_plan_shows_a_routines_next_time_not_a_past_one(env):
    # NOW = 01:00Z Fri 18 Dec (06:30 IST). A Mon–Fri 01:10 IST routine stored with today's 01:10 (already past)
    # and a one-off at 07:30 IST today: the routine's next time is Mon 21 Dec 01:10 IST, so the one-off comes first.
    t, _, _ = env
    t["requests"].put_item(Item={"request_id": "rt", "flat_id": "F01", "ready_by": "2026-12-17T19:40:00Z",
                                 "target_c": Decimal(55), "repeat_days": ["mon", "tue", "wed", "thu", "fri"],
                                 "priority": "normal"})
    t["requests"].put_item(Item={"request_id": "one", "flat_id": "F01", "ready_by": "2026-12-18T02:00:00Z",
                                 "target_c": Decimal(55), "repeat_days": [], "priority": "normal"})
    reqs = call("GET /my-plan", "f01")[1]["requests"]
    assert [(r["request_id"], r["next_ready"]) for r in reqs] == [("one", "2026-12-18T02:00:00Z"),
                                                                  ("rt", "2026-12-20T19:40:00Z")]


# ---- POST /requests/remove ----
def test_resident_removes_own_saved_time_and_replans(env):
    t, lam, _ = env
    rid = call("POST /requests", "f01", REQ)[1]["request"]["request_id"]
    lam.invocations.clear()
    code, body = call("POST /requests/remove", "f01", {"request_id": rid})
    assert code == 200 and body["removed"] == rid and not t["requests"].items
    assert lam.invocations[0]["payload"] == {"reason": "new_request", "flat_id": "F01"}
    assert call("POST /requests/remove", "f01", {"request_id": rid})[0] == 404     # already gone
    assert call("POST /requests/remove", "f01", {})[0] == 400


def test_remove_respects_privacy(env):
    t, _, _ = env
    rid = call("POST /requests", "admin", {**REQ, "flat_id": "F02"})[1]["request"]["request_id"]
    assert call("POST /requests/remove", "f01", {"request_id": rid, "flat_id": "F02"})[0] == 403
    assert call("POST /requests/remove", "f01", {"request_id": rid})[0] == 404     # not in the resident's flat
    assert len(t["requests"].items) == 1
    assert call("POST /requests/remove", "admin", {"request_id": rid, "flat_id": "F02"})[0] == 200
