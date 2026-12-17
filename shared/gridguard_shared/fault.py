"""Physics-informed stuck-thermostat rule (playbook slide 11), made robust.

OWNER: Manas (logic). Called by the ingest Lambda on every telemetry message AND by the
simulator benchmark, so the false-positive rate is measured on the same code that runs in AWS.

Rule: flag when the cycle's energy exceeds ENERGY_FACTOR × what the physics model expects,
while the geyser is still drawing near rated power (kW ≥ POWER_FRACTION × rated, e.g. ≥ 1.8 kW for 2 kW).

    modelled_kwh = m × c × ΔT / 3600 × loss_factor        (same model as the heating equation)
    threshold    = ENERGY_FACTOR × modelled_kwh

Why the loss factor is in the expectation (team decision, 2026-12-17; see CLAUDE.md):
the playbook's literal 1.3 × (m·c·ΔT/3600) at a fixed 12→55 °C leaves a normal cycle only 4%
of margin, and it FALSE-ALARMS on every normal cycle with a 60 °C target or a colder inlet. With the
loss factor in the expectation, a normal cycle sits ~30% below the threshold for any target, while
a stuck thermostat at 2 kW is still caught 8 min (15 L) / 14 min (25 L) after a normal cycle would end.
"""
from __future__ import annotations

from dataclasses import dataclass

from .physics import DEFAULT_LOSS_FACTOR, ideal_energy_kwh

ENERGY_FACTOR = 1.3      # playbook slide 11
POWER_FRACTION = 0.9     # playbook: ≥1.8 kW for a 2 kW heater


@dataclass
class FaultResult:
    suspected: bool
    threshold_kwh: float
    reason: str = ""


def threshold_kwh(tank_l: float, inlet_c: float, target_c: float,
                  loss_factor: float = DEFAULT_LOSS_FACTOR, energy_factor: float = ENERGY_FACTOR) -> float:
    return energy_factor * ideal_energy_kwh(tank_l, inlet_c, target_c) * loss_factor


def evaluate_stuck_thermostat(*, tank_l: float, rated_kw: float, inlet_c: float, target_c: float,
                              cycle_energy_kwh: float, kw: float, state: str,
                              loss_factor: float = DEFAULT_LOSS_FACTOR,
                              energy_factor: float = ENERGY_FACTOR,
                              power_fraction: float = POWER_FRACTION) -> FaultResult:
    thr = threshold_kwh(tank_l, inlet_c, target_c, loss_factor, energy_factor)
    if state not in ("heating", "override"):
        return FaultResult(False, thr)
    if cycle_energy_kwh > thr and kw >= power_fraction * rated_kw:
        return FaultResult(
            True, thr,
            f"Cycle energy {cycle_energy_kwh:.2f} kWh exceeds {thr:.2f} kWh (1.3× physics model) "
            f"while drawing {kw:.2f} kW of {rated_kw:.1f} kW rated: suspected stuck thermostat",
        )
    return FaultResult(False, thr)
