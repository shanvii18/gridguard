"""GridGuard data contract — exactly the playbook minimum (slide 10). No extra fields.

| Object    | Fields                                                         | Owner  |
|-----------|----------------------------------------------------------------|--------|
| Device    | flat_id, tank_l, rated_kw, mode, plan_version                  | Manas  |
| Telemetry | timestamp, flat_id, kw, state, energy_kwh, source              | Both   |
| Request   | request_id, flat_id, ready_by, target_c, repeat_days, priority | Both   |
| Plan      | flat_id, start, end, version, valid_until, status              | Manas  |
| Metrics   | scenario_id, mode, peak_kw, over_limit_min, on_time_pct, kwh   | Manas  |

Rules (playbook): store UTC, display IST; validate inputs.
Timestamps are ISO-8601 UTC strings ending in "Z", e.g. "2026-12-17T02:30:00Z".
Changing anything here requires agreement from both Shanvi and Manas (log it in CLAUDE.md).
"""
from __future__ import annotations

import re
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Mapping

FLAT_ID_RE = re.compile(r"^F(0[1-9]|[1-4][0-9]|50)$")      # 50 flats: F01..F50

# Allowed values. Fields come from the playbook; these value sets are agreed defaults.
DEVICE_MODES = {"managed", "opt_out"}                              # slide 04 #09 opt-in
DEVICE_STATES = {"heating", "queued", "paused", "idle", "override"}  # slide 03 #05
TELEMETRY_SOURCES = {"simulator", "device"}
REQUEST_PRIORITIES = {"normal", "urgent"}                          # "urgent" used only in P1
REPEAT_DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")    # slide 03 #02
PLAN_STATUSES = {"scheduled", "active", "done", "cancelled", "infeasible"}
SCENARIO_MODES = {"unmanaged", "timer", "gridguard"}               # slide 13 baselines


class ContractError(ValueError):
    """Raised when a payload violates the data contract."""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_utc(value: Any, name: str) -> datetime:
    """Accept only explicit-UTC ISO strings ("...Z" or "+00:00")."""
    if not isinstance(value, str):
        raise ContractError(f"{name} must be an ISO-8601 UTC string")
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ContractError(f"{name} is not valid ISO-8601: {value!r}") from exc
    if dt.tzinfo is None or dt.utcoffset() != timezone.utc.utcoffset(None):
        raise ContractError(f"{name} must be UTC (suffix 'Z'), got {value!r}")
    return dt


def _flat_id(v: Any) -> str:
    if not isinstance(v, str) or not FLAT_ID_RE.match(v):
        raise ContractError(f"flat_id must match F01..F50, got {v!r}")
    return v


def _num(v: Any, name: str, lo: float, hi: float) -> float:
    if isinstance(v, bool):
        raise ContractError(f"{name} must be a number")
    try:
        v = float(v)  # tolerates Decimal from DynamoDB
    except (TypeError, ValueError) as exc:
        raise ContractError(f"{name} must be a number") from exc
    if not (lo <= v <= hi):
        raise ContractError(f"{name}={v} out of range [{lo}, {hi}]")
    return v


def _int(v: Any, name: str) -> int:
    try:
        i = int(v)
    except (TypeError, ValueError) as exc:
        raise ContractError(f"{name} must be an integer") from exc
    if i != float(v) or i < 0:
        raise ContractError(f"{name} must be a non-negative integer")
    return i


def _enum(v: Any, name: str, allowed) -> str:
    if v not in allowed:
        raise ContractError(f"{name} must be one of {sorted(allowed)}, got {v!r}")
    return v


def _require(d: Mapping[str, Any], *keys: str) -> None:
    missing = [k for k in keys if d.get(k) is None]
    if missing:
        raise ContractError(f"missing required field(s): {', '.join(missing)}")


class _Base:
    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class Device(_Base):
    flat_id: str
    tank_l: float
    rated_kw: float
    mode: str
    plan_version: int
    # Decision D9 (P2 vacation mode): no heating is planned before this UTC time. Missing = at home.
    away_until: str | None = None

    @classmethod
    def from_dict(cls, d: Mapping[str, Any]) -> "Device":
        _require(d, "flat_id", "tank_l", "rated_kw", "mode", "plan_version")
        away = d.get("away_until")
        if away is not None:
            parse_utc(away, "away_until")
        return cls(_flat_id(d["flat_id"]), _num(d["tank_l"], "tank_l", 5, 100),
                   _num(d["rated_kw"], "rated_kw", 0.5, 5), _enum(d["mode"], "mode", DEVICE_MODES),
                   _int(d["plan_version"], "plan_version"), away)

    def to_dict(self) -> dict[str, Any]:
        out = asdict(self)
        if out["away_until"] is None:
            del out["away_until"]
        return out

    def away_at(self, now: datetime) -> bool:
        return self.away_until is not None and parse_utc(self.away_until, "away_until") > now


@dataclass
class Telemetry(_Base):
    """energy_kwh = energy used in the current heating cycle (resets when a new cycle starts),
    so the ingest Lambda can apply the slide-11 fault rule per message."""
    timestamp: str
    flat_id: str
    kw: float
    state: str
    energy_kwh: float
    source: str

    @classmethod
    def from_dict(cls, d: Mapping[str, Any]) -> "Telemetry":
        _require(d, "timestamp", "flat_id", "kw", "state", "energy_kwh", "source")
        parse_utc(d["timestamp"], "timestamp")
        return cls(d["timestamp"], _flat_id(d["flat_id"]), _num(d["kw"], "kw", 0, 10),
                   _enum(d["state"], "state", DEVICE_STATES), _num(d["energy_kwh"], "energy_kwh", 0, 50),
                   _enum(d["source"], "source", TELEMETRY_SOURCES))


@dataclass
class Request(_Base):
    """repeat_days = [] means a one-off request."""
    request_id: str
    flat_id: str
    ready_by: str
    target_c: float
    repeat_days: list[str] = field(default_factory=list)
    priority: str = "normal"

    @classmethod
    def from_dict(cls, d: Mapping[str, Any]) -> "Request":
        _require(d, "flat_id", "ready_by", "target_c")
        parse_utc(d["ready_by"], "ready_by")
        days = d.get("repeat_days") or []
        if not isinstance(days, list) or any(x not in REPEAT_DAYS for x in days):
            raise ContractError(f"repeat_days must be a subset of {list(REPEAT_DAYS)}")
        return cls(str(d.get("request_id") or uuid.uuid4()), _flat_id(d["flat_id"]), d["ready_by"],
                   _num(d["target_c"], "target_c", 30, 60),
                   sorted(set(days), key=REPEAT_DAYS.index),
                   _enum(d.get("priority", "normal"), "priority", REQUEST_PRIORITIES))


@dataclass
class Plan(_Base):
    """One heating segment. Max two segments per flat per version (slide 08) = max two rows."""
    flat_id: str
    start: str
    end: str
    version: int
    valid_until: str
    status: str

    @classmethod
    def from_dict(cls, d: Mapping[str, Any]) -> "Plan":
        _require(d, "flat_id", "start", "end", "version", "valid_until", "status")
        if parse_utc(d["end"], "end") <= parse_utc(d["start"], "start"):
            raise ContractError("end must be after start")
        parse_utc(d["valid_until"], "valid_until")
        return cls(_flat_id(d["flat_id"]), d["start"], d["end"], _int(d["version"], "version"),
                   d["valid_until"], _enum(d["status"], "status", PLAN_STATUSES))

    @property
    def sort_key(self) -> str:
        return f"{self.version:08d}#{self.start}"


@dataclass
class Metrics(_Base):
    scenario_id: str
    mode: str
    peak_kw: float
    over_limit_min: float
    on_time_pct: float
    kwh: float

    @classmethod
    def from_dict(cls, d: Mapping[str, Any]) -> "Metrics":
        _require(d, "scenario_id", "mode", "peak_kw", "over_limit_min", "on_time_pct", "kwh")
        return cls(str(d["scenario_id"])[:64], _enum(d["mode"], "mode", SCENARIO_MODES),
                   _num(d["peak_kw"], "peak_kw", 0, 1000),
                   _num(d["over_limit_min"], "over_limit_min", 0, 24 * 60),
                   _num(d["on_time_pct"], "on_time_pct", 0, 100), _num(d["kwh"], "kwh", 0, 100000))


# ---- Team decision 2026-12-17 (see CLAUDE.md "Decisions"): fault alert record ----
# Playbook slide 03/11 requires an admin warning on a suspected fault, and the demo (slide 14,
# 1:25–1:50) shows it. Slide 10 has no object for it (Decision D2).
ALERT_TYPES = {"suspected_stuck_thermostat"}
ALERT_STATUSES = {"open", "resolved"}


@dataclass
class Alert(_Base):
    """One alert per fault episode. Opened by the ingest Lambda; resolved when the geyser goes idle."""
    flat_id: str
    type: str
    status: str
    opened_at: str
    last_seen: str
    energy_kwh: float
    threshold_kwh: float
    kw: float
    message: str
    resolved_at: str | None = None


# ---- Decision D3 (2026-12-17): building-level load ----
# Playbook slide 07: P_available = max(0, 68 − P_base − P_pump − P_other); slide 03 #03: recompute
# capacity when pump or base load changes. The simulator publishes this on topic gridguard/building.
# Stored in the Telemetry table under flat_id = BUILDING_ID.
BUILDING_ID = "BUILDING"


@dataclass
class BuildingLoad(_Base):
    timestamp: str
    base_kw: float
    pump_kw: float
    other_kw: float
    source: str
    # Decision D8 (P1 cold-wave adjustment): optional estimate of the cold-water inlet temperature, from one
    # building-level reading. Approximate. Missing = the configured inlet (12 °C) is used.
    inlet_c: float | None = None

    @classmethod
    def from_dict(cls, d: Mapping[str, Any]) -> "BuildingLoad":
        _require(d, "timestamp", "base_kw", "pump_kw", "other_kw", "source")
        parse_utc(d["timestamp"], "timestamp")
        inlet = d.get("inlet_c")
        return cls(d["timestamp"], _num(d["base_kw"], "base_kw", 0, 500), _num(d["pump_kw"], "pump_kw", 0, 100),
                   _num(d["other_kw"], "other_kw", 0, 500), _enum(d["source"], "source", TELEMETRY_SOURCES),
                   None if inlet is None else _num(inlet, "inlet_c", -5, 40))

    def to_dict(self) -> dict[str, Any]:
        out = asdict(self)
        if out["inlet_c"] is None:
            del out["inlet_c"]
        return out

    @property
    def uncontrolled_kw(self) -> float:
        return self.base_kw + self.pump_kw + self.other_kw


# ---- Messages on MQTT (not stored objects) ----
# Scheduler → device, topic gridguard/cmd/{flat_id}: a versioned schedule the device caches for
# offline operation (playbook slide 09). Devices reject a command whose version is lower than the
# one they hold (stale-command rejection).
def plan_command(flat_id: str, version: int, valid_until: str, plans: list["Plan"], issued_at: str,
                 mode: str = "managed") -> dict:
    """gridguard/cmd/{flat_id}. `mode` (Decision D6): "opt_out" tells the device to run on its own
    thermostat/timer and ignore segments; "managed" = heat only inside non-cancelled segments."""
    return {"flat_id": flat_id, "version": version, "valid_until": valid_until, "issued_at": issued_at,
            "mode": _enum(mode, "mode", DEVICE_MODES),
            "segments": [{"start": p.start, "end": p.end, "status": p.status} for p in plans]}


# Admin POST /demo → topic gridguard/demo (simulator listens). "replan" is handled in the cloud.
DEMO_ACTIONS = {"pump_on", "pump_off", "inject_fault", "clear_fault",
                "cloud_disconnect", "cloud_reconnect", "replan",
                "cold_wave_on", "cold_wave_off"}                    # D8: simulated cold inlet water (P1)
DEMO_ACTIONS_NEED_FLAT = {"inject_fault", "clear_fault"}
