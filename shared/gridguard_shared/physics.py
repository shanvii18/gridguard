"""Heating physics from the playbook (slide 06 + slide 11).

OWNER: Manas. These are the playbook equations only, so the ingest Lambda's
fault check has something to call on Day 1. Manas extends/tunes this module.
All constants are editable via env/config (playbook: "assumptions must be editable").
"""
from __future__ import annotations

import os

SPECIFIC_HEAT_KJ_PER_KG_C = 4.186
DEFAULT_LOSS_FACTOR = float(os.environ.get("LOSS_FACTOR", "1.25"))  # editable assumption


def heating_time_s(tank_l: float, inlet_c: float, target_c: float, rated_kw: float,
                   loss_factor: float = DEFAULT_LOSS_FACTOR) -> float:
    """t = (m × 4.186 × ΔT / P) × loss_factor. P in kW → t in seconds. m ≈ litres."""
    delta_t = max(0.0, target_c - inlet_c)
    return (tank_l * SPECIFIC_HEAT_KJ_PER_KG_C * delta_t / rated_kw) * loss_factor


def ideal_energy_kwh(tank_l: float, inlet_c: float, target_c: float) -> float:
    """Expected energy = m × c × ΔT / 3600 kWh (no loss factor)."""
    return tank_l * SPECIFIC_HEAT_KJ_PER_KG_C * max(0.0, target_c - inlet_c) / 3600.0


def available_kw(budget_kw: float, base_kw: float, pump_kw: float = 0.0, other_kw: float = 0.0) -> float:
    """P_available = max(0, budget − P_base − P_pump − P_other)."""
    return max(0.0, budget_kw - base_kw - pump_kw - other_kw)
