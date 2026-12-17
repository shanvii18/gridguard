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

    @classmethod
    def from_dict(cls, d: Mapping[str, Any]) -> "Device":
        _require(d, "flat_id", "tank_l", "rated_kw", "mode", "plan_version")
        return cls(_flat_id(d["flat_id"]), _num(d["tank_l"], "tank_l", 5, 100),
                   _num(d["rated_kw"], "rated_kw", 0.5, 5), _enum(d["mode"], "mode", DEVICE_MODES),
                   _int(d["plan_version"], "plan_version"))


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
# 1:25–1:50) shows it. Slide 10 has no object for it, so this is the one agreed addition.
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
