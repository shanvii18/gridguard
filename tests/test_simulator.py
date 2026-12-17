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


def test_stuck_thermostat_detected_within_minutes():
    fleet = model.load_fleet()
    assert 0 < model.fault_detection_latency_min(fleet[0], 55, 12.0) < 12
