from decimal import Decimal

import pytest

import ingest_handler as ingest
from fakes import FakeLambda, all_tables, device


@pytest.fixture
def tables(monkeypatch):
    monkeypatch.setenv("SCHEDULER_FUNCTION_NAME", "gridguard-dev-scheduler")
    t = all_tables(devices=[device("F01")])
    t["lambda"] = FakeLambda()
    ingest.set_fakes(tables={k: v for k, v in t.items() if k != "lambda"}, lambda_client=t["lambda"])
    return t


def open_alerts(t):
    return [v for (pk, sk), v in t.items.items() if sk == "OPEN"]


def history(t):
    return [v for (pk, sk), v in t.items.items() if sk != "OPEN"]


def msg(minute=0, **kw):
    m = {"timestamp": f"2026-12-17T02:{minute:02d}:00Z", "flat_id": "F01", "kw": 2.0, "state": "heating",
         "energy_kwh": 0.5, "source": "simulator", "topic_flat_id": "F01"}
    m.update(kw)
    return m


def test_normal_message_stored_with_ttl(tables):
    assert ingest.handler(msg()) == {"ok": 1, "rejected": 0, "alerts_opened": 0}
    item = tables["telemetry"].puts[0]
    assert item["expires_at"] > 0 and "topic_flat_id" not in item
    assert set(item) == {"timestamp", "flat_id", "kw", "state", "energy_kwh", "source", "expires_at"}


def test_invalid_and_topic_mismatch_rejected(tables):
    out = ingest.handler([msg(flat_id="F99"), msg(topic_flat_id="F02"), msg(source=None)])
    assert out == {"ok": 0, "rejected": 3, "alerts_opened": 0}
    assert tables["telemetry"].puts == []


def test_full_normal_cycle_never_alerts(tables):
    # 15 L, 12→55 °C at 2 kW: modelled cycle ≈ 0.94 kWh over ~28 min (5-min telemetry)
    for i, e in enumerate([0.17, 0.33, 0.50, 0.67, 0.83, 0.94]):
        ingest.handler(msg(minute=i * 5, energy_kwh=e))
    ingest.handler(msg(minute=30, state="idle", kw=0.0, energy_kwh=0.94))
    assert tables["alerts"].items == {}


def test_stuck_thermostat_one_alert_per_episode_then_resolved(tables):
    # threshold for 15 L @ 55 °C ≈ 1.22 kWh; stuck geyser keeps drawing 2 kW
    out = ingest.handler([msg(minute=35, energy_kwh=1.25), msg(minute=40, energy_kwh=1.42),
                          msg(minute=45, energy_kwh=1.58)])
    assert out["alerts_opened"] == 1
    [open_alert] = open_alerts(tables["alerts"])
    assert open_alert["status"] == "open" and open_alert["opened_at"] == "2026-12-17T02:35:00Z"
    assert open_alert["last_seen"] == "2026-12-17T02:45:00Z"
    # resident/admin cuts power → idle → alert moves to history
    ingest.handler(msg(minute=50, state="idle", kw=0.0, energy_kwh=1.58))
    assert open_alerts(tables["alerts"]) == []
    [hist] = history(tables["alerts"])
    assert hist["status"] == "resolved" and hist["resolved_at"] == "2026-12-17T02:50:00Z" and hist["expires_at"]


def test_60c_request_does_not_false_alarm(tables):
    # Regression: with the literal fixed 12→55 °C threshold (~0.98 kWh) this normal 60 °C cycle alarmed.
    tables["requests"].put_item(Item={"flat_id": "F01", "request_id": "r1", "target_c": Decimal("60")})
    ingest._cache.clear()
    ingest.handler(msg(energy_kwh=1.05))  # normal 15 L 12→60 °C cycle ≈ 1.05 kWh
    assert tables["alerts"].items == {}


def test_high_energy_but_low_power_is_not_fault(tables):
    ingest.handler(msg(energy_kwh=1.5, kw=1.0))
    assert tables["alerts"].items == {}


def test_unregistered_device_still_stored(tables):
    ingest.handler(msg(flat_id="F02", topic_flat_id="F02"))
    assert len(tables["telemetry"].puts) == 1 and tables["alerts"].items == {}


def building(minute=0, **kw):
    m = {"timestamp": f"2026-12-17T02:{minute:02d}:00Z", "base_kw": 30.0, "pump_kw": 0.0, "other_kw": 0.0,
         "source": "simulator", "topic_kind": "building"}
    m.update(kw)
    return m


def test_building_load_stored_and_pump_triggers_replan(tables):
    ingest.handler(building(0))                       # first reading → replan (no previous)
    ingest.handler(building(5, base_kw=30.5))         # small drift → no replan
    ingest.handler(building(10, base_kw=30.5, pump_kw=5.0))   # pump ON → replan now
    reasons = [i["payload"]["reason"] for i in tables["lambda"].invocations]
    assert reasons == ["building_load_change", "building_load_change"]
    assert ("BUILDING", "2026-12-17T02:10:00Z") in tables["telemetry"].items


def test_building_out_of_order_ignored_and_invalid_rejected(tables):
    ingest.handler(building(10))
    ingest.handler(building(5, pump_kw=5.0))          # older message → stored but no replan
    assert len(tables["lambda"].invocations) == 1
    assert ingest.handler(building(15, base_kw=-1))["rejected"] == 1


def test_uncontrolled_geyser_start_triggers_replan_once(tables):
    ingest.handler(msg(0, kw=0.0, state="idle", energy_kwh=0.0))
    ingest.handler(msg(1, state="override", energy_kwh=0.03))
    ingest.handler(msg(2, state="override", energy_kwh=0.07))
    calls = [c for c in tables["lambda"].invocations if c["payload"]["reason"] == "building_load_change"]
    assert len(calls) == 1 and calls[0]["payload"]["flat_id"] == "F01"


def test_managed_heating_does_not_trigger_replan(tables):
    ingest.handler(msg(0, kw=0.0, state="idle", energy_kwh=0.0))
    ingest.handler(msg(1))
    assert tables["lambda"].invocations == []
