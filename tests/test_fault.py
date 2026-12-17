"""Property test: across the whole supported envelope, a normal cycle NEVER alerts and a
stuck thermostat ALWAYS alerts within a bounded time. These numbers go in the writeup."""
import itertools

import pytest

from gridguard_shared.fault import evaluate_stuck_thermostat, threshold_kwh
from gridguard_shared.physics import DEFAULT_LOSS_FACTOR, ideal_energy_kwh

TANKS = [10, 15, 25, 35, 50]
RATED = [1.5, 2.0, 3.0]
TARGETS = list(range(30, 61))          # full contract range of target_c
CFG_INLET = 12                         # inlet the ingest Lambda assumes (editable config)
SAFE_INLETS = [7, 9, 12, 16, 20, 25]   # actual inlet from 5 °C colder than config upward


@pytest.mark.parametrize("tank,rated,inlet", list(itertools.product(TANKS, RATED, SAFE_INLETS)))
def test_normal_cycle_never_alerts(tank, rated, inlet):
    for target in TARGETS:
        normal_end = ideal_energy_kwh(tank, inlet, target) * DEFAULT_LOSS_FACTOR
        r = evaluate_stuck_thermostat(tank_l=tank, rated_kw=rated, inlet_c=CFG_INLET, target_c=target,
                                      cycle_energy_kwh=normal_end, kw=rated, state="heating")
        assert not r.suspected, f"false alarm {tank}L inlet {inlet} -> {target}"


def test_known_limit_extreme_cold_inlet_low_target():
    """Documented limit: inlet ≥6 °C colder than config AND low target can false-alarm.
    Removed by P1 cold-wave adjustment (feeds the real inlet estimate into inlet_c)."""
    normal_end = ideal_energy_kwh(15, 5, 35) * DEFAULT_LOSS_FACTOR
    assert evaluate_stuck_thermostat(tank_l=15, rated_kw=2, inlet_c=CFG_INLET, target_c=35,
                                     cycle_energy_kwh=normal_end, kw=2, state="heating").suspected
    # ...and passing the real inlet fixes it
    assert not evaluate_stuck_thermostat(tank_l=15, rated_kw=2, inlet_c=5, target_c=35,
                                         cycle_energy_kwh=normal_end, kw=2, state="heating").suspected


def test_stuck_thermostat_detected_within_bound():
    worst_min = 0.0
    for tank, rated, target in itertools.product(TANKS, RATED, TARGETS):
        normal_end = ideal_energy_kwh(tank, CFG_INLET, target) * DEFAULT_LOSS_FACTOR
        thr = threshold_kwh(tank, CFG_INLET, target)
        minutes_extra = (thr - normal_end) / rated * 60
        worst_min = max(worst_min, minutes_extra)
        r = evaluate_stuck_thermostat(tank_l=tank, rated_kw=rated, inlet_c=CFG_INLET, target_c=target,
                                      cycle_energy_kwh=thr + 0.01, kw=rated, state="heating")
        assert r.suspected
    # 50 L @ 1.5 kW, 60 °C is the slowest case
    assert worst_min < 45


def test_playbook_example_detection_latency():
    for tank, expected_min in ((15, 8.4), (25, 14.1)):
        thr, normal = threshold_kwh(tank, 12, 55), ideal_energy_kwh(tank, 12, 55) * 1.25
        assert (thr - normal) / 2.0 * 60 == pytest.approx(expected_min, abs=0.1)
