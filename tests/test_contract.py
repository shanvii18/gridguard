import pytest

from gridguard_shared.contract import ContractError, Device, Metrics, Plan, Request, Telemetry
from gridguard_shared.physics import available_kw, heating_time_s, ideal_energy_kwh


def test_telemetry_valid():
    t = Telemetry.from_dict({"timestamp": "2026-12-17T02:30:00Z", "flat_id": "F07", "kw": 2.0,
                             "state": "heating", "energy_kwh": 0.4, "source": "simulator"})
    assert set(t.to_dict()) == {"timestamp", "flat_id", "kw", "state", "energy_kwh", "source"}


@pytest.mark.parametrize("bad", [
    {"flat_id": "F51"}, {"flat_id": "7"}, {"state": "on"}, {"kw": -1},
    {"timestamp": "2026-12-17T08:00:00"},          # naive → rejected
    {"timestamp": "2026-12-17T08:00:00+05:30"},    # IST → rejected (store UTC)
])
def test_telemetry_invalid(bad):
    base = {"timestamp": "2026-12-17T02:30:00Z", "flat_id": "F07", "kw": 2.0,
            "state": "heating", "energy_kwh": 0.4, "source": "simulator"}
    with pytest.raises(ContractError):
        Telemetry.from_dict({**base, **bad})


def test_request_defaults_and_days_order():
    r = Request.from_dict({"flat_id": "F01", "ready_by": "2026-12-18T02:30:00Z", "target_c": 55,
                           "repeat_days": ["fri", "mon", "mon"]})
    assert r.repeat_days == ["mon", "fri"] and r.priority == "normal" and r.request_id


def test_plan_rules():
    p = Plan.from_dict({"flat_id": "F02", "start": "2026-12-18T01:55:00Z", "end": "2026-12-18T02:25:00Z",
                        "version": 3, "valid_until": "2026-12-18T03:00:00Z", "status": "scheduled"})
    assert p.sort_key == "00000003#2026-12-18T01:55:00Z"
    with pytest.raises(ContractError):
        Plan.from_dict({**p.to_dict(), "end": p.start})


def test_device_and_metrics():
    d = Device.from_dict({"flat_id": "F50", "tank_l": 25, "rated_kw": 2, "mode": "managed", "plan_version": 0})
    assert set(d.to_dict()) == {"flat_id", "tank_l", "rated_kw", "mode", "plan_version"}
    with pytest.raises(ContractError):
        Metrics.from_dict({"scenario_id": "s1", "mode": "random", "peak_kw": 1, "over_limit_min": 0,
                           "on_time_pct": 100, "kwh": 1})


def test_playbook_physics_examples():
    # Slide 06: 2 kW, 12→55 °C: 15 L ≈ 28 min, 25 L ≈ 47 min
    assert round(heating_time_s(15, 12, 55, 2) / 60) == 28
    assert round(heating_time_s(25, 12, 55, 2) / 60) == 47
    # Slide 11 thresholds = 1.3 × ideal: ~0.98 and ~1.63 kWh
    assert 1.3 * ideal_energy_kwh(15, 12, 55) == pytest.approx(0.98, abs=0.01)
    assert 1.3 * ideal_energy_kwh(25, 12, 55) == pytest.approx(1.63, abs=0.01)
    assert available_kw(68, 30, 5) == 33 and available_kw(68, 70) == 0
