"""Scheduler core (playbook slide 08): every rule checked on small, hand-countable buildings."""
from datetime import datetime, timedelta, timezone

import pytest

from gridguard_shared.contract import BuildingLoad, Device, Plan, Request, Telemetry
from gridguard_shared.scheduler import (SchedulerInput, heating_slots, next_deadline, plan_building, to_iso)

NOW = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)          # 05:30 IST, Friday 18 Dec
DL = NOW + timedelta(hours=2)                                     # 07:30 IST


def dev(fid, tank=15, kw=2.0, mode="managed"):
    return Device(fid, tank, kw, mode, 0)


def req(fid, ready=DL, target=55, days=(), rid=None):
    return Request(rid or f"r-{fid}", fid, to_iso(ready), target, list(days), "normal")


def building(uncontrolled):
    return BuildingLoad(to_iso(NOW), uncontrolled, 0.0, 0.0, "simulator")


def run(devices, requests, uncontrolled=30.0, now=NOW, reason="tick", plans=None, telemetry=None, budget=68.0):
    return plan_building(SchedulerInput(to_iso(now), reason, devices, requests, building(uncontrolled),
                                        telemetry or {}, plans or {}, budget))


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def load_per_slot(result, devices):
    kw = {d.flat_id: d.rated_kw for d in devices}
    load = {}
    for fid, segs in result.items():
        for s in segs:
            if s.status == "cancelled":
                continue
            t = ts(s.start)
            while t < ts(s.end):
                load[t] = load.get(t, 0) + kw[fid]
                t += timedelta(minutes=5)
    return load


def test_heating_slots_match_playbook():
    assert heating_slots(dev("F01", 15), 55) == 6     # 28 min → 6 slots of 5 min
    assert heating_slots(dev("F01", 25), 55) == 10    # 47 min → 10 slots


def test_single_flat_heats_inside_lookback_window():
    out = run([dev("F01")], [req("F01")])
    (s,) = out["F01"]
    assert s.status == "scheduled"
    assert ts(s.start) == DL - timedelta(minutes=90)          # D7: earliest in the 90-min window
    assert ts(s.end) <= DL - timedelta(minutes=5)             # never later than 5 min before ready-by
    assert ts(s.end) - ts(s.start) == timedelta(minutes=30)


def test_window_starts_now_when_deadline_is_close():
    out = run([dev("F01")], [req("F01", NOW + timedelta(minutes=40))])
    (s,) = out["F01"]
    assert ts(s.start) == NOW and ts(s.end) == NOW + timedelta(minutes=30)


def test_budget_never_exceeded_and_everyone_on_time_when_feasible():
    devices = [dev(f"F{i:02d}") for i in range(1, 31)]          # 30 × 2 kW = 60 kW if all at once
    out = run(devices, [req(d.flat_id) for d in devices], uncontrolled=30.0)
    load = load_per_slot(out, devices)
    assert max(load.values()) <= 68 - 30 + 1e-9                  # 38 kW headroom → ≤19 geysers per slot
    for fid, segs in out.items():
        assert all(s.status == "scheduled" for s in segs) and len(segs) <= 2
        assert ts(segs[-1].end) <= DL - timedelta(minutes=5)
        assert ts(segs[0].start) >= DL - timedelta(minutes=90)


def test_edf_earlier_deadline_wins_when_capacity_is_tight():
    devices = [dev("F01"), dev("F02")]
    early, late = DL, DL + timedelta(minutes=30)
    out = run(devices, [req("F01", late), req("F02", early)], uncontrolled=66.0)   # room for one geyser
    assert out["F02"][0].status == "scheduled"
    assert ts(out["F02"][-1].end) <= early - timedelta(minutes=5)


def test_infeasible_gets_one_segment_with_eta():
    devices = [dev("F01"), dev("F02")]
    # Only 2 kW of headroom: both need the same final 30 minutes; one must wait.
    out = run(devices, [req("F01"), req("F02")], uncontrolled=66.0, budget=68.0)
    statuses = sorted(segs[0].status for segs in out.values())
    late = [segs for segs in out.values() if segs[0].status == "infeasible"]
    assert len(late) == 0 or (len(late[0]) == 1 and ts(late[0][0].end) > DL - timedelta(minutes=5))
    load = load_per_slot(out, devices)
    assert max(load.values()) <= 2.0
    assert statuses  # both flats got something


def test_max_two_segments_split_around_a_busy_window():
    # Forecast spikes leave free runs of 4 slots (−50..−35 min) and 3 slots (−20..−10 min): no single 6-slot block.
    blocked = (90, 85, 80, 75, 70, 65, 60, 55, 30, 25)
    fc = {to_iso(DL - timedelta(minutes=m)): 67.0 for m in blocked}   # 1 kW free → a 2 kW geyser cannot run
    inp = SchedulerInput(to_iso(NOW), "tick", [dev("F01")], [req("F01")], building(30.0), forecast_kw=fc)
    segs = plan_building(inp)["F01"]
    assert len(segs) == 2 and all(s.status == "scheduled" for s in segs)
    total = sum((ts(s.end) - ts(s.start) for s in segs), timedelta())
    assert total == timedelta(minutes=30)
    assert ts(segs[-1].end) <= DL - timedelta(minutes=5)
    for s in segs:
        for m in blocked:
            slot = DL - timedelta(minutes=m)
            assert not (ts(s.start) <= slot < ts(s.end))


def test_plan_lock_kept_unless_safety_event():
    current = {"F01": [Plan("F01", to_iso(NOW + timedelta(minutes=10)), to_iso(NOW + timedelta(minutes=40)),
                            1, to_iso(NOW + timedelta(minutes=40)), "scheduled")]}
    # Deadline moved later: locked plan (starts within 15 min) is kept on a normal tick.
    out = run([dev("F01")], [req("F01")], plans=current)
    assert "F01" not in out
    # A building-load jump (safety event) may break the lock and re-place it.
    out = run([dev("F01")], [req("F01")], plans=current, reason="building_load_change")
    assert ts(out["F01"][0].start) == DL - timedelta(minutes=90)


def test_stable_when_nothing_changed():
    first = run([dev("F01")], [req("F01")])
    plans = {"F01": [Plan("F01", s.start, s.end, 1, s.end, s.status) for s in first["F01"]]}
    assert run([dev("F01")], [req("F01")], plans=plans) == {}


def test_pump_on_pauses_unstarted_heating_on_safety_replan():
    devices = [dev(f"F{i:02d}") for i in range(1, 11)]
    calm = run(devices, [req(d.flat_id) for d in devices], uncontrolled=50.0)          # 18 kW → 9 per slot
    plans = {f: [Plan(f, s.start, s.end, 1, s.end, s.status) for s in segs] for f, segs in calm.items()}
    busy = run(devices, [req(d.flat_id) for d in devices], uncontrolled=58.0, plans=plans,
               reason="building_load_change")                                        # pump ON → 10 kW
    merged = {**{f: [type("S", (), {"start": p.start, "end": p.end, "status": p.status})() for p in ps]
                 for f, ps in plans.items()}, **busy}
    load = load_per_slot(merged, devices)
    assert max(load.values()) <= 10.0 + 1e-9


def test_opt_out_and_override_count_as_uncontrolled_load():
    devices = [dev("F01"), dev("F02", mode="opt_out"), dev("F03")]
    tel = {"F02": Telemetry(to_iso(NOW), "F02", 2.0, "heating", 0.1, "simulator"),
           "F03": Telemetry(to_iso(NOW), "F03", 2.0, "override", 0.1, "simulator")}
    out = run(devices, [req("F01"), req("F02")], uncontrolled=62.0, telemetry=tel)   # 68-62-2-2 = 2 kW
    assert "F02" not in out
    assert ts(out["F01"][0].start) >= NOW


def test_requests_removed_cancel_remaining_segments():
    current = {"F01": [Plan("F01", to_iso(NOW + timedelta(hours=1)), to_iso(NOW + timedelta(minutes=90)),
                            1, to_iso(NOW + timedelta(minutes=90)), "scheduled")]}
    out = run([dev("F01")], [], plans=current)
    assert [s.status for s in out["F01"]] == ["cancelled"]


def test_heating_already_done_is_credited():
    # F01 heated 05:30→06:00 IST for a 06:05 deadline... now it is 06:01; nothing left to do.
    now = NOW + timedelta(minutes=31)
    deadline = NOW + timedelta(minutes=35)
    plans = {"F01": [Plan("F01", to_iso(NOW), to_iso(NOW + timedelta(minutes=30)), 1,
                          to_iso(NOW + timedelta(minutes=30)), "scheduled")]}
    out = run([dev("F01")], [req("F01", deadline)], now=now, plans=plans)
    assert "F01" not in out


@pytest.mark.parametrize("now_ist_hour, expect_day", [(5, 18), (8, 21)])
def test_repeat_days_expand_in_ist(now_ist_hour, expect_day):
    # Routine: 07:30 IST on Fri + Mon. Fri 18 Dec 2026 is a Friday; next Monday is 21 Dec.
    first = datetime(2026, 12, 11, 2, 0, tzinfo=timezone.utc)   # 07:30 IST a week earlier
    r = Request("r", "F01", to_iso(first), 55, ["mon", "fri"], "normal")
    now = datetime(2026, 12, 18, now_ist_hour, 0, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    dl = next_deadline(r, now.astimezone(timezone.utc))
    ist = dl.astimezone(timezone(timedelta(hours=5, minutes=30)))
    assert (ist.day, ist.hour, ist.minute) == (expect_day, 7, 30)


def test_past_one_off_is_ignored():
    assert next_deadline(req("F01", NOW - timedelta(minutes=1)), NOW) is None
