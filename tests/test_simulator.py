"""Simulator + benchmark: identical inputs across modes, GridGuard within the ceiling, D1 holds."""
import model
from benchmark import run


def test_fleet_file_is_valid_contract():
    fleet = model.load_fleet()
    assert [d.flat_id for d in fleet] == [f"F{i:02d}" for i in range(1, 51)]
    assert {d.mode for d in fleet} == {"managed", "opt_out"}


def test_same_seed_same_inputs():
    fleet = model.load_fleet()
    a, b = model.make_scenario(7, fleet), model.make_scenario(7, fleet)
    assert a.ready_by == b.ready_by and a.base_kw == b.base_kw and a.pump_kw == b.pump_kw


def test_healthy_cycle_energy_matches_physics_model():
    fleet = model.load_fleet()
    g = model.Geyser(fleet[0], 12.0, 55.0)
    while not g.satisfied:
        g.step(True, 12.0)
    assert 0.93 <= g.total_kwh <= 0.97          # 15 L, 12→55 °C × 1.25 loss ≈ 0.94 kWh


def test_three_mornings_gridguard_stays_under_ceiling(tmp_path):
    s = run(3, tmp_path)
    g, u = s["modes"]["gridguard"], s["modes"]["unmanaged"]
    assert g["peak_kw_worst"] <= model.CEILING_KW
    assert g["peak_kw_avg"] < u["peak_kw_avg"]
    assert g["on_time_pct_avg"] >= 95
    assert s["healthy_samples_false_alarms"] == 0
    assert (tmp_path / "metrics.json").exists() and (tmp_path / "summary.md").exists()
    fair = s["gridguard_fairness"]
    assert set(fair) == {"late_flat_mornings_opt_out", "late_flat_mornings_managed",
                         "managed_flats_ever_late", "max_mornings_late_one_managed_flat"}
    assert fair["max_mornings_late_one_managed_flat"] <= fair["late_flat_mornings_managed"]
    assert "Who was late under GridGuard" in (tmp_path / "summary.md").read_text(encoding="utf-8")


def test_default_bump_keeps_headline_inputs_and_stress_raises_base_load():
    fleet = model.load_fleet()
    a = model.make_scenario(7, fleet)
    b = model.make_scenario(7, fleet, morning_bump_kw=model.BASE_MORNING_BUMP_KW)
    s = model.make_scenario(7, fleet, morning_bump_kw=model.BASE_MORNING_BUMP_KW + 10)
    assert a.base_kw == b.base_kw and a.ready_by == s.ready_by and a.pump_kw == s.pump_kw
    assert max(s.base_nominal_kw) > max(a.base_nominal_kw) + 9


def test_stress_summary_is_labelled(tmp_path):
    s = run(1, tmp_path, morning_bump_kw=model.BASE_MORNING_BUMP_KW + 10)
    assert s["morning_bump_kw"] == model.BASE_MORNING_BUMP_KW + 10
    assert "Stress test" in (tmp_path / "summary.md").read_text(encoding="utf-8")


def test_stuck_thermostat_detected_within_minutes():
    fleet = model.load_fleet()
    assert 0 < model.fault_detection_latency_min(fleet[0], 55, 12.0) < 12


def test_keep_trace_records_which_flats_heat_each_minute():
    # Used by scripts/export_ui_data.py for the landing page's before/after building.
    fleet = model.load_fleet()
    sc = model.make_scenario(0, fleet)
    r = model.simulate(sc, fleet, "unmanaged", keep_trace=True)
    assert len(r.heating) == len(r.trace)
    i = max(range(len(r.trace)), key=lambda k: r.trace[k][3])
    # every listed flat draws its rated power: geyser kW at the peak minute matches the trace
    rated = {d.flat_id: d.rated_kw for d in fleet}
    assert abs(sum(rated[f] for f in r.heating[i]) - r.trace[i][2]) < 0.05
