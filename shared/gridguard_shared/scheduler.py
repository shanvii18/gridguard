"""Scheduler core INTERFACE. OWNER: Manas (implements `plan_building`).

The same function runs in two places, so the benchmark measures exactly what AWS runs:
  - Scheduler Lambda (backend/scheduler/scheduler_handler.py, Shanvi) on EventBridge ticks,
    new requests and building-load changes;
  - the local simulator / 100-morning benchmark (Manas).

Playbook slide 08 rules the implementation must follow:
  5-min timestep · 90-min lookback · latest feasible slot ends 5 min before deadline ·
  per bucket forecast base + scheduled geysers ≤ 68 kW · earliest deadline first, then prior
  delay debt · adapt: defer unstarted slots / pause eligible heating when measured load rises ·
  15-min plan lock except safety events · max two heating segments · infeasible → earliest ETA.

Conventions agreed with the Lambda:
  - All times are UTC ISO strings ending in "Z" (contract.parse_utc / to_iso below).
  - Request.repeat_days are IST weekdays (residents think in IST). Expand them in Asia/Kolkata.
  - Return ONLY flats whose plan changes. The Lambda versions, stores and publishes them.
  - Infeasible request: return one segment with status "infeasible" at the earliest feasible
    window; its `end` is the ETA shown to the resident (no extra field needed).
  - Opted-out devices (Device.mode == "opt_out") get no segments.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone

from .contract import BuildingLoad, Device, Plan, Request, Telemetry

PLANNING_BUDGET_KW = 68.0
CEILING_KW = 72.0
SLOT_MINUTES = 5
LOOKBACK_MINUTES = 90
PLAN_LOCK_MINUTES = 15
MAX_SEGMENTS = 2

REASONS = {"tick", "new_request", "building_load_change", "demo", "manual"}
SAFETY_REASONS = {"building_load_change"}   # may break the 15-min plan lock


@dataclass
class Segment:
    start: str
    end: str
    status: str = "scheduled"          # Plan.status values


@dataclass
class SchedulerInput:
    now: str                                        # UTC ISO "Z"
    reason: str
    devices: list[Device]
    requests: list[Request]
    building: BuildingLoad | None                   # latest measured building load (None = unknown)
    telemetry: dict[str, Telemetry] = field(default_factory=dict)      # latest per flat_id
    current_plans: dict[str, list[Plan]] = field(default_factory=dict)  # latest version per flat_id
    budget_kw: float = PLANNING_BUDGET_KW


def to_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def plan_building(inp: SchedulerInput) -> dict[str, list[Segment]]:
    """Return {flat_id: [Segment, ...]} (max two per flat) for flats whose plan changes.

    MANAS: replace this body with the greedy deadline-aware scheduler.
    The Lambda treats NotImplementedError as "scheduler not deployed yet" and does nothing.
    """
    raise NotImplementedError("scheduler core not implemented yet (owner: Manas)")
