"""P2: vacation mode (D9) and Quick Warm / Full Hot (target presets on existing requests)."""
from datetime import timedelta

import pytest

from gridguard_shared.contract import ContractError, Device
from gridguard_shared.scheduler import heating_slots, plan_building, SchedulerInput, to_iso
from test_api import call, env  # noqa: F401  (fixture re-used)
from test_scheduler_core import DL, NOW, dev, req


def away(fid, until):
    return Device(fid, 15, 2.0, "managed", 0, to_iso(until))


# ---------- vacation mode ----------
def test_device_away_field_is_optional_and_checked():
    d = Device.from_dict({"flat_id": "F01", "tank_l": 15, "rated_kw": 2, "mode": "managed", "plan_version": 1})
    assert "away_until" not in d.to_dict() and not d.away_at(NOW)
    a = away("F01", NOW + timedelta(days=2))
    assert a.away_at(NOW) and not a.away_at(NOW + timedelta(days=3))
    with pytest.raises(ContractError):
        Device.from_dict({**d.to_dict(), "away_until": "tomorrow"})


def test_no_heating_planned_while_away():
    out = plan_building(SchedulerInput(to_iso(NOW), "tick", [away("F01", DL + timedelta(hours=1))], [req("F01")], None))
    assert "F01" not in out


def test_routine_resumes_after_vacation():
    # Daily 07:30 IST routine; away until tomorrow 06:00 IST → the next plan is for tomorrow's 07:30, not today's.
    r = req("F01", days=("mon", "tue", "wed", "thu", "fri", "sat", "sun"))
    out = plan_building(SchedulerInput(to_iso(NOW), "tick", [away("F01", DL + timedelta(hours=22))], [r], None))
    (seg,) = out["F01"]
    assert seg.start > to_iso(DL + timedelta(hours=22)) and seg.end <= to_iso(DL + timedelta(days=1))


def test_going_away_cancels_what_was_planned():
    from gridguard_shared.contract import Plan
    first = plan_building(SchedulerInput(to_iso(NOW), "tick", [dev("F01")], [req("F01")], None))
    plans = {"F01": [Plan("F01", s.start, s.end, 1, s.end, s.status) for s in first["F01"]]}
    out = plan_building(SchedulerInput(to_iso(NOW), "tick", [away("F01", DL + timedelta(hours=1))], [req("F01")], None,
                                       current_plans=plans))
    assert [s.status for s in out["F01"]] == ["cancelled"]


def test_vacation_api_set_clear_and_rules(env):  # noqa: F811
    t, _, _ = env
    code, body = call("POST /my-device", "f01", {"away_until": "2026-12-20T00:30:00Z"})
    assert code == 200 and body["away_until"] == "2026-12-20T00:30:00Z"
    assert t["devices"].items[("F01", None)]["away_until"] == "2026-12-20T00:30:00Z"
    # a one-off while away is refused (routines are kept and resume after)
    one_off = {"ready_by": "2026-12-19T02:00:00Z", "target_c": 55, "repeat_days": []}
    assert call("POST /requests", "f01", one_off)[0] == 409
    assert call("POST /requests", "f01", {**one_off, "repeat_days": ["mon"]})[0] == 201
    assert call("POST /my-device", "f01", {"away_until": None})[0] == 200
    assert "away_until" not in t["devices"].items[("F01", None)]
    assert call("POST /requests", "f01", one_off)[0] == 201
    # past, too far, malformed, other flat
    assert call("POST /my-device", "f01", {"away_until": "2026-12-17T00:00:00Z"})[0] == 400
    assert call("POST /my-device", "f01", {"away_until": "2027-02-01T00:00:00Z"})[0] == 400
    assert call("POST /my-device", "f01", {"away_until": "soon"})[0] == 400
    assert call("POST /my-device", "f01", {"away_until": "2026-12-20T00:30:00Z", "flat_id": "F02"})[0] == 403


def test_twin_marks_away_flats(env):  # noqa: F811
    call("POST /my-device", "f01", {"away_until": "2026-12-20T00:30:00Z"})
    twin = {x["flat_id"]: x for x in call("GET /metrics", "admin")[1]["twin"]}
    assert twin["F01"]["away"] and not twin["F02"]["away"]


# ---------- Quick Warm / Full Hot ----------
def test_quick_warm_needs_less_heating_than_full_hot():
    d = dev("F01", 15)
    assert heating_slots(d, 40) < heating_slots(d, 55)          # quick warm 40 °C vs full hot 55 °C
    quick = plan_building(SchedulerInput(to_iso(NOW), "tick", [d], [req("F01", target=40)], None))
    full = plan_building(SchedulerInput(to_iso(NOW), "tick", [d], [req("F01", target=55)], None))
    assert quick["F01"][0].end < full["F01"][0].end


def test_going_away_stops_heating_that_already_started():
    # A plan running right now (inside the 15-min plan lock) is cancelled too when the flat goes away.
    from gridguard_shared.contract import Plan
    start, end = to_iso(NOW - timedelta(minutes=10)), to_iso(NOW + timedelta(minutes=20))
    plans = {"F01": [Plan("F01", start, end, 1, end, "scheduled")]}
    out = plan_building(SchedulerInput(to_iso(NOW), "new_request", [away("F01", DL + timedelta(hours=1))],
                                       [req("F01")], None, current_plans=plans))
    assert [s.status for s in out["F01"]] == ["cancelled"]
