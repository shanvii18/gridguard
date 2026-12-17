"""Local rehearsal of the whole live loop, before the slide-15 acceptance checks on AWS.

Real code everywhere except the network: API Lambda → (async) Scheduler Lambda with the real scheduler core →
IoT cmd → live simulator (run_live.LiveBuilding) → telemetry → ingest Lambda (faults, replan triggers) → tables.
AWS is replaced only by the in-memory fakes; messages are delivered between components at once.
"""
import json
from datetime import datetime, timedelta, timezone

import pytest

import api_handler as api
import ingest_handler as ih
import metrics_view as mv
import run_live as rl
import scheduler_handler as sh
from fakes import FakeIot, FakeLambda, all_tables, device
from gridguard_shared import aws
from model import BUDGET_KW, load_fleet, to_iso

START = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)   # 05:30 IST


def ev(route, flat=None, body=None, qs=None):
    claims = {"cognito:groups": "[admin]"} if flat is None else {"cognito:groups": "[resident]", "custom:flat_id": flat}
    e = {"routeKey": route, "queryStringParameters": qs, "requestContext": {"authorizer": {"jwt": {"claims": claims}}}}
    if body is not None:
        e["body"] = json.dumps(body)
    return e


class Loop:
    def __init__(self, monkeypatch):
        monkeypatch.setenv("SCHEDULER_FUNCTION_NAME", "gridguard-dev-scheduler")
        fleet = load_fleet()
        self.tables = all_tables(devices=[device(d.flat_id, d.tank_l, d.rated_kw, d.mode) for d in fleet])
        self.lam, self.iot = FakeLambda(), FakeIot()
        ih.set_fakes(tables=self.tables, lambda_client=self.lam, iot_client=self.iot)
        self.now = START
        monkeypatch.setattr(mv, "utc_now", lambda: self.now)
        self.b = rl.LiveBuilding(fleet, log=lambda *_: None)
        for g in self.b.geysers.values():
            g.temp_c = 12.0                               # every tank starts cold
        self.li = self.pi = 0
        self.loads: list[tuple[datetime, float, bool]] = []   # (time, total kW, pump on)
        self.replans: list[str] = []

    def api(self, route, flat=None, body=None, qs=None):
        r = api.handler(ev(route, flat, body, qs))
        self.deliver()
        return r["statusCode"], json.loads(r["body"])

    def deliver(self):
        """Run requested replans and hand IoT messages to the simulator until nothing new is pending."""
        while self.li < len(self.lam.invocations) or self.pi < len(self.iot.published):
            while self.li < len(self.lam.invocations):
                p = self.lam.invocations[self.li]["payload"]
                self.li += 1
                self.replans.append(p.get("reason"))
                sh.handler({**p, "now": to_iso(self.now)})
            while self.pi < len(self.iot.published):
                m = self.iot.published[self.pi]
                self.pi += 1
                if m["topic"].startswith("gridguard/cmd/"):
                    self.b.on_command(m["payload"])
                elif m["topic"] == "gridguard/demo":
                    action = self.b.on_demo(m["payload"], self.now)
                    if action in ("pump_on", "pump_off"):           # D3: building load at once (as run_live does)
                        at = self.now + timedelta(seconds=20)
                        ih.handler({**self.b.building_now(at), "topic_kind": "building"})
                    if action == "cloud_reconnect":
                        tel, bl = self.b.step(self.now, 0.0)
                        ih.handler([{**t, "topic_flat_id": t["flat_id"]} for t in tel] + [{**bl, "topic_kind": "building"}])

    def minutes(self, n):
        for _ in range(n):
            self.now += timedelta(minutes=1)
            tel, bl = self.b.step(self.now)
            self.loads.append((self.now, bl["base_kw"] + bl["pump_kw"] + sum(t["kw"] for t in tel), self.b.pump_on))
            if self.b.online:
                ih.handler([{**t, "topic_flat_id": t["flat_id"]} for t in tel] + [{**bl, "topic_kind": "building"}])
            if self.now.minute % 5 == 0:
                sh.handler({"reason": "tick", "now": to_iso(self.now)})
            self.deliver()

    def latest(self, flat):
        return aws.latest_item("telemetry", "flat_id", flat)


@pytest.fixture
def loop(monkeypatch):
    return Loop(monkeypatch)


def ready(loop, minutes):
    return to_iso(loop.now + timedelta(minutes=minutes))


def test_1_request_to_plan_command_and_heating(loop):
    code, body = loop.api("POST /requests", "F07", {"ready_by": ready(loop, 60), "target_c": 55, "repeat_days": []})
    assert code == 201
    assert "new_request" in loop.replans
    cmd = [m for m in loop.iot.published if m["topic"] == "gridguard/cmd/F07"]
    assert cmd and cmd[-1]["payload"]["segments"]                       # plan + command within the same call
    assert loop.b.plans["F07"].version == cmd[-1]["payload"]["version"]
    loop.minutes(40)
    code, plan = loop.api("GET /my-plan", "F07")
    assert code == 200 and plan["plan"]["segments"]
    assert loop.b.geysers["F07"].temp_c >= 54                          # hot before the ready-by time
    assert any(m["payload"].get("flat_id") == "F07" for m in loop.iot.published if "cmd" in m["topic"])


def test_2_weekday_routine_plans_next_ist_weekday(loop):
    code, body = loop.api("POST /requests", "F09", {"ready_by": ready(loop, 120), "target_c": 50,
                                                    "repeat_days": ["mon", "tue", "wed", "thu", "fri"]})
    assert code == 201
    assert loop.b.plans.get("F09") and loop.b.plans["F09"].segments


def test_3_pump_on_replans_and_load_stays_under_budget(loop):
    flats = [f"F{i:02d}" for i in range(1, 51) if i not in (13, 37)][:32]
    for f in flats:                                                   # a heavy morning: 32 flats, same ready-by
        assert loop.api("POST /requests", f, {"ready_by": ready(loop, 75), "target_c": 55, "repeat_days": []})[0] == 201
    loop.minutes(20)
    before = len(loop.replans)
    assert loop.api("POST /demo", None, {"action": "pump_on"})[0] == 202
    assert "building_load_change" in loop.replans[before:]            # replan within the same step (seconds)
    loop.minutes(55)
    worst = max(kw for t, kw, pump in loop.loads)
    assert worst <= BUDGET_KW + 0.8, f"worst {worst:.1f} kW"         # base noise is ±0.6 kW around the forecast
    late = [f for f in flats if loop.b.geysers[f].temp_c < 50 and loop.b.plans[f].segments[-1][2] != "infeasible"]
    assert not late


def test_4_infeasible_flat_gets_an_eta(loop):
    for i, f in enumerate(f"F{i:02d}" for i in range(1, 51) if i not in (13, 37)):
        loop.api("POST /requests", f, {"ready_by": ready(loop, 35), "target_c": 55, "repeat_days": []})
    code, plan = loop.api("GET /my-plan", "F48")
    infeasible = [f for f, p in loop.b.plans.items() if any(st == "infeasible" for s, e, st in p.segments)]
    assert infeasible                                                 # 48 flats can't all heat in 35 min
    code, plan = loop.api("GET /my-plan", infeasible[0])
    assert plan["plan"]["infeasible"] and plan["plan"]["eta"]


def test_10_fault_opens_one_alert_and_clears_on_idle(loop):
    loop.api("POST /requests", "F07", {"ready_by": ready(loop, 60), "target_c": 55, "repeat_days": []})
    assert loop.api("POST /demo", None, {"action": "inject_fault", "flat_id": "F07"})[0] == 202
    loop.minutes(70)
    code, m = loop.api("GET /metrics")
    alerts = [a for a in m["open_alerts"] if a["flat_id"] == "F07"]
    assert len(alerts) == 1 and alerts[0]["type"] == "suspected_stuck_thermostat"
    loop.api("POST /demo", None, {"action": "clear_fault", "flat_id": "F07"})
    loop.minutes(3)
    code, m = loop.api("GET /metrics")
    assert not [a for a in m["open_alerts"] if a["flat_id"] == "F07"]


def test_9_offline_keeps_cached_plan_and_reconnect_replans(loop):
    loop.api("POST /requests", "F07", {"ready_by": ready(loop, 50), "target_c": 55, "repeat_days": []})
    loop.minutes(2)
    loop.api("POST /demo", None, {"action": "cloud_disconnect"})
    stored_before = len(loop.tables["telemetry"].items)
    loop.minutes(15)
    assert not loop.b.online
    assert len(loop.tables["telemetry"].items) == stored_before       # nothing reaches the cloud
    assert loop.b.geysers["F07"].cycle_kwh > 0 or loop.b.geysers["F07"].temp_c > 30   # cached plan ran
    before = len(loop.replans)
    loop.api("POST /demo", None, {"action": "cloud_reconnect"})
    assert loop.b.online and loop.replans[before:]                    # cloud replans on reconnect
    assert len(loop.tables["telemetry"].items) > stored_before


def test_9_opt_out_and_back_in(loop):
    code, body = loop.api("POST /my-device", "F07", {"mode": "opt_out"})
    assert code == 200 and loop.b.plans["F07"].mode == "opt_out"
    loop.minutes(2)
    assert loop.latest("F07")["state"] == "override"
    code, body = loop.api("POST /my-device", "F07", {"mode": "managed"})
    assert code == 200 and loop.b.plans["F07"].mode == "managed"


def test_9_heat_now_respects_budget(loop):
    flats = [f"F{i:02d}" for i in range(1, 51) if i not in (7, 13, 37)][:30]
    for f in flats:
        loop.api("POST /requests", f, {"ready_by": ready(loop, 40), "target_c": 55, "repeat_days": []})
    loop.minutes(3)
    loop.api("POST /requests", "F07", {"ready_by": ready(loop, 33), "target_c": 55, "repeat_days": []})   # "Heat now"
    loop.minutes(30)
    assert max(kw for t, kw, p in loop.loads) <= BUDGET_KW + 0.8


def test_12_resident_cannot_read_another_flat(loop):
    code, _ = loop.api("GET /my-plan", "F07", qs={"flat_id": "F08"})
    assert code == 403


def test_5_admin_twin_shows_all_50_live(loop):
    loop.minutes(2)
    code, m = loop.api("GET /metrics")
    assert code == 200 and len(m["twin"]) == 50
    states = {t["flat_id"]: t["state"] for t in m["twin"]}
    assert states["F13"] == "override" and states["F01"] == "idle"
