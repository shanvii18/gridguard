"""Live simulator logic (feature B): command cache, stale rejection, segments, opt-out, demo actions, offline."""
from datetime import datetime, timedelta, timezone

import pytest

import run_live as rl
from gridguard_shared.contract import BuildingLoad, Device, Telemetry
from model import BUDGET_KW, PUMP_KW, load_fleet, to_iso

T0 = datetime(2026, 12, 18, 0, 30, tzinfo=timezone.utc)   # 06:00 IST


def fleet(n=50):
    return load_fleet()[:n]


def cmd(flat, version, start_min, end_min, valid_extra=0, mode="managed", status="scheduled"):
    s, e = T0 + timedelta(minutes=start_min), T0 + timedelta(minutes=end_min)
    return {"flat_id": flat, "version": version, "valid_until": to_iso(e + timedelta(minutes=valid_extra)),
            "issued_at": to_iso(T0), "mode": mode,
            "segments": [] if mode == "opt_out" else [{"start": to_iso(s), "end": to_iso(e), "status": status}]}


def by_flat(tel):
    return {t["flat_id"]: t for t in tel}


@pytest.fixture
def b():
    x = rl.LiveBuilding([d for d in fleet() if d.mode == "managed"][:10], log=lambda *_: None)
    for g in x.geysers.values():
        g.temp_c = 12.0
    return x


def test_messages_match_the_contract(b):
    tel, bl = b.step(T0 + timedelta(minutes=1))
    assert len(tel) == 10
    for t in tel:
        Telemetry.from_dict(t)
    BuildingLoad.from_dict(bl)
    assert bl["pump_kw"] == 0 and 20 < bl["base_kw"] < 32


def test_heats_only_inside_its_segment(b):
    assert b.on_command(cmd("F01", 1, 5, 20)) == "accepted"
    t = by_flat(b.step(T0 + timedelta(minutes=2))[0])["F01"]
    assert (t["state"], t["kw"]) == ("queued", 0)
    t = by_flat(b.step(T0 + timedelta(minutes=6))[0])["F01"]
    assert (t["state"], t["kw"]) == ("heating", 2) and t["energy_kwh"] > 0
    assert by_flat(b.step(T0 + timedelta(minutes=6))[0])["F02"]["state"] == "idle"   # no plan → no heat


def test_stale_and_duplicate_commands_are_rejected(b):
    assert b.on_command(cmd("F01", 5, 5, 20)) == "accepted"
    assert b.on_command(cmd("F01", 4, 0, 60)) == "stale"
    assert b.on_command(cmd("F01", 5, 0, 60)) == "duplicate"
    assert b.plans["F01"].version == 5
    assert b.on_command(cmd("F01", 6, 30, 40)) == "accepted"


def test_invalid_command_and_unknown_flat(b):
    assert b.on_command({"flat_id": "F01"}) == "invalid"
    assert b.on_command(cmd("F49", 1, 0, 10)) == "invalid"        # not in this 10-flat building


def test_expired_plan_defers_heating(b):
    b.on_command(cmd("F01", 1, 0, 10))
    t = by_flat(b.step(T0 + timedelta(minutes=12))[0])["F01"]
    assert t["kw"] == 0 and t["state"] == "idle"


def test_opt_out_runs_on_own_thermostat_as_override(b):
    assert b.on_command(cmd("F01", 2, 0, 0, mode="opt_out")) == "accepted"
    t = by_flat(b.step(T0 + timedelta(minutes=1))[0])["F01"]
    assert (t["state"], t["kw"]) == ("override", 2)


def test_pump_demo_changes_building_load(b):
    assert b.on_demo({"action": "pump_on"}, T0) == "pump_on"
    assert b.building_now(T0)["pump_kw"] == PUMP_KW
    assert b.step(T0 + timedelta(minutes=1))[1]["pump_kw"] == PUMP_KW
    b.on_demo({"action": "pump_off"}, T0)
    assert b.step(T0 + timedelta(minutes=2))[1]["pump_kw"] == 0
    assert b.on_demo({"action": "replan"}, T0) is None            # handled in the cloud
    assert b.on_demo({"action": "nonsense"}, T0) is None


def test_stuck_thermostat_keeps_drawing_after_the_plan(b):
    b.on_command(cmd("F01", 1, 0, 3))
    b.on_demo({"action": "inject_fault", "flat_id": "F01"}, T0)
    for m in range(1, 60):
        t = by_flat(b.step(T0 + timedelta(minutes=m))[0])["F01"]
    assert t["kw"] == 2 and t["energy_kwh"] > 1.5                  # far beyond a normal 15 L cycle (~0.94 kWh)
    b.on_demo({"action": "clear_fault", "flat_id": "F01"}, T0)
    assert by_flat(b.step(T0 + timedelta(minutes=61))[0])["F01"]["kw"] == 0


def test_offline_ignores_commands_and_keeps_cached_plan(b):
    b.on_command(cmd("F01", 1, 0, 30))
    assert b.on_demo({"action": "cloud_disconnect"}, T0) == "cloud_disconnect"
    assert b.on_command(cmd("F01", 2, 40, 50)) == "ignored_offline"
    assert b.on_demo({"action": "pump_on"}, T0) is None           # can't arrive while "offline"
    t = by_flat(b.step(T0 + timedelta(minutes=5))[0])["F01"]
    assert t["state"] == "heating"                                 # valid cache keeps running
    assert b.on_demo({"action": "cloud_reconnect"}, T0) == "cloud_reconnect" and b.online
    assert b.on_command(cmd("F01", 2, 40, 50)) == "accepted"


def test_offline_local_budget_pauses_what_does_not_fit():
    flats = [d for d in fleet() if d.mode == "managed"][:20]
    b = rl.LiveBuilding(flats, log=lambda *_: None)
    for g in b.geysers.values():
        g.temp_c = 12.0
    for d in flats:
        b.on_command(cmd(d.flat_id, 1, 0, 40 + int(d.flat_id[1:])))   # different deadlines
    b.last_uncontrolled_kw = 50.0                                   # room = 68 − 50 − 2 = 16 kW → 8 geysers
    b.on_demo({"action": "cloud_disconnect"}, T0)
    tel = by_flat(b.step(T0 + timedelta(minutes=1))[0])
    heating = [f for f, t in tel.items() if t["kw"] > 0]
    assert len(heating) == 8
    assert sum(1 for t in tel.values() if t["state"] == "paused") == 12
    # earliest-ending segments go first
    assert set(heating) == set(sorted(tel, key=lambda f: int(f[1:]))[:8])
    assert BUDGET_KW - 50 - 2 >= 2 * len(heating)


def test_tank_stays_hot_until_the_daily_use_at_10_ist(b):
    b.on_command(cmd("F01", 1, 0, 30))
    for m in range(1, 31):
        b.step(T0 + timedelta(minutes=m))
    hot = b.geysers["F01"].temp_c
    assert hot > 40
    for m in range(31, 200):                       # 06:31 → 09:19 IST: still hot (only standby loss)
        b.step(T0 + timedelta(minutes=m))
    assert b.geysers["F01"].temp_c > hot - 4
    b.step(T0 + timedelta(minutes=240))            # 10:00 IST
    assert b.geysers["F01"].temp_c <= rl.USE_DROP_TO_C


def test_dry_run_end_to_end(capsys):
    assert rl.main(["--dry-run", "--minutes", "2", "--step-seconds", "0"]) == 0
    out = capsys.readouterr().out
    assert out.count("gridguard/building ") == 6 and "stopped" in out      # 2 min × 3 updates (20 s)


def test_live_messages_are_never_stamped_in_the_future(capsys):
    import json
    started = datetime.now(timezone.utc)
    assert rl.main(["--dry-run", "--minutes", "1", "--step-seconds", "0"]) == 0
    stamps = [json.loads(line.split(" ", 1)[1])["timestamp"] for line in capsys.readouterr().out.splitlines()
              if line.startswith("gridguard/building ")]
    first = datetime.fromisoformat(stamps[0].replace("Z", "+00:00"))
    assert len(stamps) == 3 and first <= started + timedelta(seconds=1)   # was ~20 s ahead of real time


def test_fault_fast_forward_crosses_threshold_within_two_minutes():
    """Demo fast-forward: an injected fault passes the D1 threshold within ~1 min of full power."""
    from gridguard_shared.fault import threshold_kwh
    b = rl.LiveBuilding(rl.load_fleet(), fault_head_start_min=1.0)
    b.on_demo({"action": "inject_fault", "flat_id": "F07"}, T0)
    g = b.geysers["F07"]
    thr = threshold_kwh(g.device.tank_l, rl.CONFIGURED_INLET_C, rl.DEFAULT_TARGET_C)
    assert g.cycle_kwh < thr
    for k in range(1, 5):                                # four 20-second updates
        b.step(T0 + timedelta(seconds=20 * k), 20 / 60)
    assert g.cycle_kwh > thr and g.kw == g.device.rated_kw


def test_fault_without_fast_forward_starts_from_zero():
    b = rl.LiveBuilding(rl.load_fleet())
    b.on_demo({"action": "inject_fault", "flat_id": "F07"}, T0)
    assert b.geysers["F07"].cycle_kwh == 0


def test_minutes_guard():
    with pytest.raises(SystemExit):
        rl.main(["--dry-run", "--minutes", "0"])


def test_heats_an_eta_slot_too(b):
    """A delayed flat (plan 'infeasible' = earliest slot that fits) still heats in that slot."""
    assert b.on_command(cmd("F01", 1, 5, 20, status="infeasible")) == "accepted"
    t = by_flat(b.step(T0 + timedelta(minutes=6))[0])["F01"]
    assert (t["state"], t["kw"]) == ("heating", 2)
