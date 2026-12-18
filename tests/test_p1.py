"""P1 (after P0 works end-to-end): urgent hot water, cold-wave adjustment (D8), predictive overload.
Each part keeps the P0 promise: the 68 kW planning budget is never bypassed."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

import api_handler as api
import ingest_handler as ingest
import metrics_view as mv
import run_live as rl
from gridguard_shared.contract import BuildingLoad, ContractError, Request
from gridguard_shared.scheduler import heating_slots, plan_building, SchedulerInput, to_iso
from test_api import NOW as API_NOW, call, env  # noqa: F401  (fixture re-used)
from test_ingest import building as bmsg, msg, tables  # noqa: F401  (fixture re-used)
from test_run_live import T0, b  # noqa: F401  (fixture re-used)
from test_scheduler_core import DL, NOW, dev, load_per_slot, run, ts


def urgent(fid, ready=DL, target=55):
    return Request(f"u-{fid}", fid, to_iso(ready), target, [], "urgent")


def req(fid, ready=DL, target=55):
    return Request(f"r-{fid}", fid, to_iso(ready), target, [], "normal")


# ---------- urgent hot water ----------
def test_urgent_goes_first_when_capacity_is_short():
    # Room for ONE geyser at a time (68 − 66 = 2 kW) and the 90-min window fits only one 25 L heat-up (47 min
    # each). Same deadline: without P1 a daily tiebreak decides; with P1 the urgent flat F02 is served first.
    devices = [dev("F01", 25), dev("F02", 25)]
    out = run(devices, [req("F01"), urgent("F02")], uncontrolled=66.0)
    assert out["F02"][0].status == "scheduled"
    assert out["F01"][0].status == "infeasible"
    assert max(load_per_slot(out, devices).values()) <= 2.0      # budget never bypassed


def test_urgent_never_bypasses_the_budget():
    out = run([dev("F01")], [urgent("F01")], uncontrolled=67.0)  # only 1 kW free for a 2 kW geyser
    assert all(s.status != "scheduled" for s in out.get("F01", []))   # waits; never heats over the budget


@pytest.mark.parametrize("reason", ["building_load_change", "tick"])   # safety replan, and the lock path
def test_urgent_is_paused_last_when_load_jumps(reason):
    # Both geysers are heating (locked plans); the pump pushes the measured load over budget → one must pause.
    # F01 (normal) has MORE slack than F02 would… but F02 is urgent, so F01 is the one moved.
    from gridguard_shared.contract import Plan
    start, end = to_iso(NOW - timedelta(minutes=5)), to_iso(NOW + timedelta(minutes=25))
    plans = {f: [Plan(f, start, end, 1, end, "scheduled")] for f in ("F01", "F02")}
    devices = [dev("F01"), dev("F02")]
    out = run(devices, [req("F01", DL), urgent("F02", DL - timedelta(minutes=30))], uncontrolled=65.0,
              reason=reason, plans=plans)
    assert "F02" not in out or out["F02"][0].start <= to_iso(NOW)       # urgent keeps heating now
    assert "F01" in out and all(ts(s.start) > NOW for s in out["F01"] if s.status != "cancelled" and
                                ts(s.end) > NOW)


@pytest.mark.parametrize("body,code", [
    ({"repeat_days": ["mon"]}, 400),                                   # routines can't be urgent
    ({"ready_by": "2026-12-18T05:00:00Z"}, 400),                       # more than 3 h ahead
])
def test_urgent_request_rules(env, body, code):  # noqa: F811
    base = {"ready_by": "2026-12-18T02:00:00Z", "target_c": 55, "repeat_days": [], "priority": "urgent"}
    assert call("POST /requests", "f01", {**base, **body})[0] == code


def test_one_urgent_request_at_a_time(env):  # noqa: F811
    body = {"ready_by": "2026-12-18T02:00:00Z", "target_c": 55, "repeat_days": [], "priority": "urgent"}
    assert call("POST /requests", "f01", body)[0] == 201
    assert call("POST /requests", "f01", {**body, "ready_by": "2026-12-18T02:30:00Z"})[0] == 429
    assert call("POST /requests", "f01", {**body, "priority": "normal"})[0] == 201


# ---------- cold wave (D8) ----------
def test_building_inlet_is_optional_and_validated():
    m = {"timestamp": "2026-12-18T00:00:00Z", "base_kw": 30, "pump_kw": 0, "other_kw": 0, "source": "simulator"}
    assert "inlet_c" not in BuildingLoad.from_dict(m).to_dict()
    assert BuildingLoad.from_dict({**m, "inlet_c": 6}).to_dict()["inlet_c"] == 6
    with pytest.raises(ContractError):
        BuildingLoad.from_dict({**m, "inlet_c": 90})


def test_cold_inlet_needs_more_heating_and_starts_earlier():
    d = dev("F01", 25)
    assert heating_slots(d, 55, inlet_c=6) > heating_slots(d, 55, inlet_c=12)
    warm = plan_building(SchedulerInput(to_iso(NOW), "tick", [d], [req("F01")], None))
    cold = plan_building(SchedulerInput(to_iso(NOW), "tick", [d], [req("F01")], None, inlet_c=6))
    span = lambda segs: sum((ts(s.end) - ts(s.start)).total_seconds() for s in segs)  # noqa: E731
    assert span(cold["F01"]) > span(warm["F01"])


def test_cold_wave_reaches_the_scheduler_input():
    import scheduler_handler as sh
    from fakes import all_tables, device
    from gridguard_shared import aws
    t = all_tables(devices=[device("F01")])
    aws.use_fakes(tables=t)
    t["telemetry"].put_item(Item={"flat_id": "BUILDING", "timestamp": "2026-12-18T00:00:00Z", "base_kw": Decimal(30),
                                  "pump_kw": Decimal(0), "other_kw": Decimal(0), "source": "simulator",
                                  "inlet_c": Decimal(6)})
    inp = sh.load_state(datetime(2026, 12, 18, 0, 1, tzinfo=timezone.utc), "tick")
    assert inp.inlet_c == 6


def test_inlet_drop_triggers_replan(tables):  # noqa: F811
    ingest.handler(bmsg(0, inlet_c=12))
    ingest.handler(bmsg(5, inlet_c=11.5))              # small drift → no replan
    ingest.handler(bmsg(10, inlet_c=6))                # cold wave → replan now
    assert len(tables["lambda"].invocations) == 2


def test_fault_rule_uses_building_inlet(tables):  # noqa: F811
    # 15 L at 6 °C inlet needs ~1.07 kWh per normal cycle; 1.25 kWh is above the 12 °C threshold (1.22) but
    # normal for a cold wave (threshold ~1.39) → no false alarm once the building reports the cold inlet.
    ingest.handler(bmsg(0, inlet_c=6))
    ingest._cache.clear()
    assert ingest.handler(msg(1, energy_kwh=1.25))["alerts_opened"] == 0
    ingest.handler(bmsg(2, inlet_c=12))
    ingest._cache.clear()
    assert ingest.handler(msg(3, energy_kwh=1.25))["alerts_opened"] == 1     # same energy at 12 °C → alert


def test_simulator_cold_wave_lowers_inlet(b):  # noqa: F811
    assert b.step(T0 + timedelta(minutes=1))[1]["inlet_c"] == rl.CONFIGURED_INLET_C
    assert b.on_demo({"action": "cold_wave_on"}, T0) == "cold_wave_on"
    assert b.building_now(T0 + timedelta(minutes=2))["inlet_c"] == rl.COLD_WAVE_INLET_C
    b.on_demo({"action": "cold_wave_off"}, T0)
    assert b.step(T0 + timedelta(minutes=3))[1]["inlet_c"] == rl.CONFIGURED_INLET_C


def test_api_shows_cold_wave_and_longer_estimate(env):  # noqa: F811
    t, _, _ = env
    before = call("GET /my-plan", "f01")[1]["heating_estimate"]
    t["telemetry"].put_item(Item={"flat_id": "BUILDING", "timestamp": "2026-12-18T00:59:00Z", "base_kw": Decimal(30),
                                  "pump_kw": Decimal(0), "other_kw": Decimal(0), "source": "simulator",
                                  "inlet_c": Decimal(6)})
    after = call("GET /my-plan", "f01")[1]["heating_estimate"]
    assert after["cold_wave"] and not before["cold_wave"] and after["minutes"] > before["minutes"]
    assert call("GET /metrics", "f01")[1]["building"]["cold_wave"] is True
    assert call("POST /demo", "admin", {"action": "cold_wave_on"})[0] == 202


# ---------- predictive overload (heuristic) ----------
T = datetime(2026, 12, 18, 1, 0, tzinfo=timezone.utc)


def trace(*uncontrolled):
    """5-min buckets ending at T with the given base load (pump/other 0)."""
    n = len(uncontrolled)
    return [{"t": (T - timedelta(minutes=5 * (n - 1 - i))).strftime("%Y-%m-%dT%H:%M:%SZ"), "geysers_kw": 0.0,
             "base_kw": u, "pump_kw": 0.0, "other_kw": 0.0, "total_kw": u} for i, u in enumerate(uncontrolled)]


def test_forecast_flags_risk_from_trend_plus_planned_heating():
    planned = [(T + timedelta(minutes=10), T + timedelta(minutes=40), 2.0)] * 18        # 36 kW planned
    f = mv.predict_overload(trace(26, 28, 30, 32), planned, 0.0, T, 68.0)
    assert f["available"] and f["label"] == "heuristic"
    assert f["risk"] and f["risk_in_min"] == 15 and f["points"][0]["kw"] > 68


def test_forecast_quiet_when_load_is_flat():
    f = mv.predict_overload(trace(30, 30, 30), [(T, T + timedelta(minutes=60), 2.0)] * 10, 0.0, T, 68.0)
    assert not f["risk"] and f["peak_kw"] == 50.0


def test_forecast_trend_is_capped_and_needs_data():
    f = mv.predict_overload(trace(10, 40), [], 0.0, T, 68.0)          # steep jump: change capped at +5 kW
    assert f["points"][-1]["kw"] == 45.0
    assert mv.predict_overload([], [], 0.0, T, 68.0) == {"available": False, "label": "heuristic"}


def test_admin_metrics_include_forecast(env):  # noqa: F811
    t, _, _ = env
    t["telemetry"].put_item(Item={"flat_id": "BUILDING", "timestamp": "2026-12-18T00:55:00Z", "base_kw": Decimal(30),
                                  "pump_kw": Decimal(0), "other_kw": Decimal(0), "source": "simulator"})
    body = call("GET /metrics", "admin")[1]
    assert body["forecast"]["label"] == "heuristic" and "forecast" not in call("GET /metrics", "f01")[1]
