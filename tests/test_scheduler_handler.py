from decimal import Decimal

import pytest

import scheduler_handler as sh
from fakes import ConditionalFail, FakeIot, all_tables, device
from gridguard_shared import aws
from gridguard_shared.scheduler import Segment

NOW = "2026-12-18T01:00:00Z"   # 06:30 IST


@pytest.fixture
def env(monkeypatch):
    t = all_tables(devices=[device("F01"), device("F02", plan_version=3), device("F03", mode="opt_out")])
    iot = FakeIot()
    aws.use_fakes(tables=t, iot_client=iot)
    t["requests"].put_item(Item={"request_id": "r1", "flat_id": "F01", "ready_by": "2026-12-18T02:30:00Z",
                                 "target_c": Decimal(55), "repeat_days": [], "priority": "normal"})
    t["requests"].put_item(Item={"request_id": "old", "flat_id": "F02", "ready_by": "2026-12-17T02:30:00Z",
                                 "target_c": Decimal(55), "repeat_days": [], "priority": "normal"})
    t["telemetry"].put_item(Item={"flat_id": "BUILDING", "timestamp": "2026-12-18T00:55:00Z",
                                  "base_kw": Decimal(30), "pump_kw": Decimal(5), "other_kw": Decimal(0),
                                  "source": "simulator"})
    seen = {}

    def core(inp):
        seen["inp"] = inp
        return {"F01": [Segment("2026-12-18T01:55:00Z", "2026-12-18T02:25:00Z")],
                "F02": [Segment("2026-12-18T01:10:00Z", "2026-12-18T01:25:00Z"),
                        Segment("2026-12-18T01:40:00Z", "2026-12-18T01:55:00Z")],
                "F03": [Segment("2026-12-18T01:10:00Z", "2026-12-18T01:25:00Z")]}

    monkeypatch.setattr(sh, "CORE", core)
    return t, iot, seen


def test_replan_versions_stores_and_publishes(env):
    t, iot, seen = env
    out = sh.handler({"reason": "new_request", "now": NOW})
    assert out["published"] == {"F01": 1, "F02": 4} and out["skipped"] == ["F03"]   # opt-out never planned
    inp = seen["inp"]
    assert [r.request_id for r in inp.requests] == ["r1"]          # past one-off dropped
    assert inp.building.uncontrolled_kw == 35 and inp.reason == "new_request"
    assert t["devices"].items[("F02", None)]["plan_version"] == 4
    assert ("F02", "00000004#2026-12-18T01:40:00Z") in t["plans"].items
    cmd = next(p for p in iot.published if p["topic"] == "gridguard/cmd/F02")["payload"]
    assert cmd["version"] == 4 and len(cmd["segments"]) == 2 and cmd["valid_until"] == "2026-12-18T01:55:00Z"


def test_current_plans_loaded_for_next_run(env):
    t, iot, seen = env
    sh.handler({"reason": "tick", "now": NOW})
    sh.handler({"reason": "tick", "now": NOW})
    assert [p.version for p in seen["inp"].current_plans["F02"]] == [4, 4]


def test_eventbridge_event_is_tick_and_core_missing_is_safe(env, monkeypatch):
    def stub(inp):
        raise NotImplementedError("core not deployed")
    monkeypatch.setattr(sh, "CORE", stub)
    out = sh.handler({"source": "aws.events", "detail-type": "Scheduled Event"})
    assert out == {"status": "core_not_implemented", "reason": "tick"}


def test_invalid_core_output_rejected(env, monkeypatch):
    t, iot, _ = env
    monkeypatch.setattr(sh, "CORE", lambda inp: {"F01": [Segment("2026-12-18T02:00:00Z", "2026-12-18T01:00:00Z")],
                                                  "F02": [Segment("2026-12-18T01:00:00Z", "2026-12-18T01:05:00Z")] * 3})
    out = sh.handler({"now": NOW})
    assert sorted(out["errors"]) == ["F01", "F02"] and iot.published == []


def test_concurrent_version_bump_skips_flat(env, monkeypatch):
    t, iot, _ = env
    orig = t["devices"].update_item

    def racing(**kw):
        if kw["Key"]["flat_id"] == "F01":
            raise ConditionalFail()
        return orig(**kw)

    t["devices"].update_item = racing
    out = sh.handler({"now": NOW})
    assert "F01" in out["skipped"] and not any(p["topic"].endswith("F01") for p in iot.published)


def test_resend_publishes_current_plans_again_without_new_versions(env, monkeypatch):
    """cloud_reconnect / admin replan: a restarted device gets its still-valid plan back (same version)."""
    t, iot, seen = env
    sh.handler({"reason": "new_request", "now": NOW})
    monkeypatch.setattr(sh, "CORE", lambda inp: {})          # second run: nothing changed
    iot.published.clear()
    out = sh.handler({"reason": "demo", "resend": True, "now": NOW})
    cmds = {p["payload"]["flat_id"]: p["payload"]["version"] for p in iot.published if p["topic"].startswith("gridguard/cmd/")}
    assert out["published"] == {} and cmds == {"F01": 1, "F02": 4} and out["resent"] == ["F01", "F02"]   # never opted-out F03
    assert t["devices"].items[("F02", None)]["plan_version"] == 4                                        # no version bump


def _plan_row(t, flat, version, start, end, status="scheduled"):
    t["plans"].put_item(Item={"flat_id": flat, "plan_key": f"{version:08d}#{start}", "start": start, "end": end,
                              "version": Decimal(version), "valid_until": end, "status": status})


def test_opt_in_gets_its_plan_back_under_a_new_version(env, monkeypatch):
    """Live bug Dec 18: opt-out → opt-in bumped the device to v5 (empty cmd) while plan v3 stayed unchanged,
    so the core published nothing and the geyser never heated."""
    t, iot, _ = env
    t["devices"].items[("F01", None)]["plan_version"] = Decimal(5)
    _plan_row(t, "F01", 3, "2026-12-18T01:00:00Z", "2026-12-18T01:30:00Z")
    monkeypatch.setattr(sh, "CORE", lambda inp: {})                     # core: plan still fits, nothing changed
    out = sh.handler({"reason": "new_request", "now": NOW})
    cmd = next(p for p in iot.published if p["topic"] == "gridguard/cmd/F01")["payload"]
    assert out["reissued"] == ["F01"] and out["published"] == {"F01": 6}
    assert cmd["version"] == 6 and cmd["mode"] == "managed" and \
        [(s["start"], s["end"]) for s in cmd["segments"]] == [("2026-12-18T01:00:00Z", "2026-12-18T01:30:00Z")]
    assert t["devices"].items[("F01", None)]["plan_version"] == 6 and ("F01", "00000006#2026-12-18T01:00:00Z") in t["plans"].items


def test_no_reissue_when_versions_match_or_plan_is_over_or_opted_out(env, monkeypatch):
    t, iot, _ = env
    _plan_row(t, "F02", 3, "2026-12-18T01:00:00Z", "2026-12-18T01:30:00Z")          # device also at v3: in sync
    t["devices"].items[("F01", None)]["plan_version"] = Decimal(5)
    _plan_row(t, "F01", 3, "2026-12-18T00:20:00Z", "2026-12-18T00:50:00Z")          # plan already over
    t["devices"].items[("F03", None)]["plan_version"] = Decimal(5)
    _plan_row(t, "F03", 3, "2026-12-18T01:00:00Z", "2026-12-18T01:30:00Z")          # opted out stays without plan
    monkeypatch.setattr(sh, "CORE", lambda inp: {})
    out = sh.handler({"reason": "tick", "now": NOW})
    assert out["reissued"] == [] and not iot.published


def test_no_resend_without_flag(env, monkeypatch):
    t, iot, seen = env
    sh.handler({"reason": "new_request", "now": NOW})
    monkeypatch.setattr(sh, "CORE", lambda inp: {})
    iot.published.clear()
    assert sh.handler({"reason": "tick", "now": NOW})["resent"] == [] and not iot.published


def test_a_late_one_off_is_still_planned_until_it_gets_hot_water(env):
    """A one-off whose ready-by passed an hour ago is kept: the delayed flat still heats at its ETA."""
    t, iot, seen = env
    t["requests"].put_item(Item={"request_id": "late", "flat_id": "F01", "ready_by": "2026-12-18T00:30:00Z",
                                 "target_c": 55, "repeat_days": [], "priority": "normal"})
    sh.handler({"reason": "tick", "now": NOW})
    ids = sorted(r.request_id for r in seen["inp"].requests)
    assert "late" in ids and "old" not in ids        # a day-old one-off is still dropped
