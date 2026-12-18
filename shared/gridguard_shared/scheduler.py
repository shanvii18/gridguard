"""Scheduler core. OWNER: Manas. First version written by Shanvi's session (Dec 17) so the pipeline runs
end-to-end; Manas reviews, tests against the simulator and tunes.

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

import hashlib
import math
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from .contract import REPEAT_DAYS, BuildingLoad, Device, Plan, Request, Telemetry, parse_utc
from .physics import DEFAULT_LOSS_FACTOR, heating_time_s

PLANNING_BUDGET_KW = 68.0
CEILING_KW = 72.0
SLOT_MINUTES = 5
LOOKBACK_MINUTES = 90
PLAN_LOCK_MINUTES = 15
MAX_SEGMENTS = 2
READY_MARGIN_MINUTES = 5          # heating ends 5 min before the deadline
ETA_SEARCH_HOURS = 8              # how far past a deadline we look for the earliest feasible window
DEFAULT_UNCONTROLLED_KW = 30.0    # playbook example base load, used only when no building reading exists
INLET_C = float(os.environ.get("DEFAULT_INLET_C", "12"))

REASONS = {"tick", "new_request", "building_load_change", "demo", "manual"}
SAFETY_REASONS = {"building_load_change"}   # may break the 15-min plan lock

IST = timezone(timedelta(hours=5, minutes=30))
SLOT = timedelta(minutes=SLOT_MINUTES)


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
    # Optional extras (benchmark / future forecaster). The Lambda leaves them empty.
    forecast_kw: dict[str, float] = field(default_factory=dict)  # slot start ISO → forecast uncontrolled kW
    delay_debt: dict[str, float] = field(default_factory=dict)   # flat_id → minutes late recently (fairness)
    inlet_c: float = INLET_C


def to_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def floor_slot(dt: datetime) -> datetime:
    dt = dt.astimezone(timezone.utc).replace(second=0, microsecond=0)
    return dt - timedelta(minutes=dt.minute % SLOT_MINUTES)


def next_deadline(req: Request, now: datetime) -> datetime | None:
    """Next ready-by strictly after `now`. Repeating requests keep the IST clock time of `ready_by`
    and fire on their IST weekdays (slide 03 #02)."""
    ready = parse_utc(req.ready_by, "ready_by")
    if not req.repeat_days:
        return ready if ready > now else None
    local = ready.astimezone(IST)
    today = now.astimezone(IST).date()
    for d in range(0, 8):
        day = today + timedelta(days=d)
        if REPEAT_DAYS[day.weekday()] not in req.repeat_days:
            continue
        cand = datetime(day.year, day.month, day.day, local.hour, local.minute, tzinfo=IST).astimezone(timezone.utc)
        if cand > now and cand >= ready - timedelta(days=7):
            return cand
    return None


def overdue_deadline(req: Request, now: datetime) -> datetime | None:
    """Most recent ready-by at or before `now` within ETA_SEARCH_HOURS (a flat may still be heating late)."""
    ready = parse_utc(req.ready_by, "ready_by")
    if not req.repeat_days:
        return ready if now - timedelta(hours=ETA_SEARCH_HOURS) <= ready <= now else None
    local = ready.astimezone(IST)
    today = now.astimezone(IST).date()
    for d in range(0, 2):
        day = today - timedelta(days=d)
        if REPEAT_DAYS[day.weekday()] not in req.repeat_days:
            continue
        cand = datetime(day.year, day.month, day.day, local.hour, local.minute, tzinfo=IST).astimezone(timezone.utc)
        if now - timedelta(hours=ETA_SEARCH_HOURS) <= cand <= now and cand >= ready:
            return cand
    return None


def heating_slots(device: Device, target_c: float, inlet_c: float = INLET_C,
                  loss_factor: float = DEFAULT_LOSS_FACTOR) -> int:
    """Whole 5-min slots needed for a full heat-up (playbook slide 06 equation, rounded up)."""
    secs = heating_time_s(device.tank_l, inlet_c, target_c, device.rated_kw, loss_factor)
    return max(1, math.ceil(secs / 60 / SLOT_MINUTES - 1e-9))


@dataclass
class _Job:
    device: Device
    deadline: datetime
    target_c: float
    need: int            # slots still to heat
    done: int            # slots already heated for this deadline
    debt: float
    tiebreak: str
    urgent: bool = False  # P1 urgent hot water: placed first, never over budget


def _runs(slots: list[int]) -> list[tuple[int, int]]:
    """Sorted slot indexes → [(first, last)] contiguous runs."""
    out: list[tuple[int, int]] = []
    for i in slots:
        if out and i == out[-1][1] + 1:
            out[-1] = (out[-1][0], i)
        else:
            out.append((i, i))
    return out


class _Capacity:
    """Per-slot remaining kW for geysers, from `t0` (slot 0) onward."""

    def __init__(self, inp: SchedulerInput, t0: datetime, horizon: int, uncontrolled_now: float):
        self.t0 = t0
        self.free = []
        for i in range(horizon):
            key = to_iso(t0 + i * SLOT)
            base = inp.forecast_kw.get(key, uncontrolled_now) if i else uncontrolled_now
            self.free.append(inp.budget_kw - base)

    def idx(self, dt: datetime) -> int:
        return int((dt - self.t0) / SLOT)

    def at(self, i: int) -> datetime:
        return self.t0 + i * SLOT

    def fits(self, i: int, kw: float) -> bool:
        return 0 <= i < len(self.free) and self.free[i] >= kw - 1e-9

    def take(self, idxs, kw: float) -> None:
        for i in idxs:
            self.free[i] -= kw


# Decision D7: within the window [deadline − 90 min, deadline − 5 min] heat as EARLY as capacity allows.
# The playbook's "latest feasible slot ends 5 min before deadline" is the bound; packing every flat at the
# bound left zero slack, so any load rise made flats late (12 seeded mornings: 78 % on time vs 99 % early,
# 0.5 vs 0.1 min above 68 kW). "late" is kept for experiments.
PLACEMENT = os.environ.get("GRIDGUARD_PLACEMENT", "early")


def _place(cap: _Capacity, kw: float, need: int, lo: int, hi: int,
           max_runs: int = MAX_SEGMENTS) -> list[tuple[int, int]] | None:
    """Place `need` slots in [lo, hi] (one block preferred, at most `max_runs`): earliest by default (D7)."""
    if need <= 0:
        return []
    lo = max(lo, 0)
    ok = [i for i in range(lo, hi + 1) if cap.fits(i, kw)]
    runs = _runs(ok)
    if PLACEMENT == "early":
        for a, b in runs:
            if b - a + 1 >= need:
                return [(a, a + need - 1)]
        if max_runs >= 2:
            for x in range(len(runs) - 1):
                (a1, b1), (a2, b2) = runs[x], runs[x + 1]
                l1 = b1 - a1 + 1
                if l1 + (b2 - a2 + 1) >= need:
                    return [(a1, b1), (a2, a2 + need - l1 - 1)]
        return None
    # 'late': one contiguous block, as late as possible
    for a, b in reversed(runs):
        if b - a + 1 >= need:
            return [(b - need + 1, b)]
    if max_runs < 2:
        return None
    # 2) two blocks: the latest pair whose total covers the need (later block filled fully first)
    best = None
    for j in range(len(runs) - 1, -1, -1):
        bj = runs[j]
        lj = bj[1] - bj[0] + 1
        for k in range(j - 1, -1, -1):
            bk = runs[k]
            lk = bk[1] - bk[0] + 1
            if lj + lk >= need:
                rest = need - lj
                cand = [(bk[1] - rest + 1, bk[1]), bj]
                if best is None or cand[0][0] > best[0][0]:
                    best = cand
                break
        if best:
            return best
    return None


def _earliest(cap: _Capacity, kw: float, need: int, lo: int) -> list[tuple[int, int]] | None:
    """Earliest contiguous block of `need` slots from `lo` (infeasible → ETA)."""
    run = 0
    for i in range(max(lo, 0), len(cap.free)):
        run = run + 1 if cap.fits(i, kw) else 0
        if run == need:
            return [(i - need + 1, i)]
    return None


def _segments(cap: _Capacity, blocks, status="scheduled") -> list[Segment]:
    return [Segment(to_iso(cap.at(a)), to_iso(cap.at(b + 1)), status) for a, b in blocks]


def _live(plans: list[Plan], now: datetime) -> list[Plan]:
    return [p for p in plans if p.status != "cancelled" and parse_utc(p.end, "end") > now]


def _same(a: list[Segment], b: list[Plan]) -> bool:
    return [(s.start, s.end, s.status) for s in a] == [(p.start, p.end, p.status) for p in b]


def plan_building(inp: SchedulerInput) -> dict[str, list[Segment]]:
    """Greedy deadline-aware scheduler (playbook slide 08). Returns {flat_id: [Segment]} (max two
    per flat) for flats whose plan changes. A flat whose requests are gone gets its remaining
    segments back with status "cancelled"."""
    now = parse_utc(inp.now, "now")
    t0 = floor_slot(now)
    safety = inp.reason in SAFETY_REASONS

    # Uncontrolled load now: building base + pump + other, plus geysers we do not control right now
    # (opted-out flats and manual overrides draw power outside the plan).
    uncontrolled = inp.building.uncontrolled_kw if inp.building else DEFAULT_UNCONTROLLED_KW
    managed = {d.flat_id: d for d in inp.devices if d.mode == "managed"}
    for fid, t in inp.telemetry.items():
        if (fid not in managed or t.state == "override") and t.kw > 0:
            uncontrolled += t.kw

    # Jobs: each managed flat's next deadline (earliest over its requests).
    jobs: list[_Job] = []
    by_flat: dict[str, list[Request]] = {}
    for r in inp.requests:
        by_flat.setdefault(r.flat_id, []).append(r)
    for fid, dev in managed.items():
        current = inp.current_plans.get(fid, [])
        heating_late = any(p.status == "infeasible" and parse_utc(p.end, "end") > now for p in current)
        best = None
        back = parse_utc(dev.away_until, "away_until") if dev.away_at(now) else None   # P2 vacation (D9)
        for r in by_flat.get(fid, []):
            cands = [next_deadline(r, max(now, back) if back else now)]   # first time after the vacation
            if heating_late:
                cands.append(overdue_deadline(r, now))     # still owed hot water for a passed deadline
            for dl in cands:
                if dl and back and dl <= back:
                    continue                                 # P2 vacation mode (D9): nothing while away
                if dl and (best is None or dl < best[0]):
                    best = (dl, r.target_c, r.priority == "urgent")
        if not best:
            continue
        deadline, target, urgent = best
        need = heating_slots(dev, target, inp.inlet_c)
        # Credit heating already done for this deadline: plan segments (including the history segment the
        # scheduler keeps in every re-placed plan) that ran inside [deadline − lookback, ETA search end).
        done = 0
        window_start = deadline - timedelta(minutes=LOOKBACK_MINUTES)
        for p in current:
            ps, pe = parse_utc(p.start, "start"), parse_utc(p.end, "end")
            if p.status != "cancelled" and window_start <= ps < deadline + timedelta(hours=ETA_SEARCH_HOURS):
                done += max(0, int((min(pe, t0) - ps) / SLOT))
        tb = hashlib.sha256(f"{fid}|{deadline.date()}".encode()).hexdigest()   # rotates who waits
        jobs.append(_Job(dev, deadline, target, max(0, need - done), done, inp.delay_debt.get(fid, 0.0), tb, urgent))

    latest = max([j.deadline for j in jobs], default=now) + timedelta(hours=ETA_SEARCH_HOURS)
    horizon = int((latest - t0) / SLOT) + 2
    cap = _Capacity(inp, t0, horizon, uncontrolled)

    result: dict[str, list[Segment]] = {}
    planned: set[str] = set()

    # 1) Plan lock: keep segments that are running or start within 15 min (unless a safety event).
    lock_until = now + timedelta(minutes=PLAN_LOCK_MINUTES)
    job_by_flat = {j.device.flat_id: j for j in jobs}
    locked: dict[str, list[int]] = {}
    for fid, plans in inp.current_plans.items():
        dev = managed.get(fid)
        live = _live(plans, now)
        if not dev or not live or safety or dev.away_at(now):   # vacation (D9) also stops running heating
            continue
        if any(parse_utc(p.start, "start") <= lock_until for p in live):
            idxs = [i for p in live for i in range(max(cap.idx(parse_utc(p.start, "start")), 0),
                                                    cap.idx(parse_utc(p.end, "end")))]
            cap.take(idxs, dev.rated_kw)
            locked[fid] = idxs
    # Measured load already above budget → pause eligible heating: unlock the flats with the most slack
    # (time to deadline minus heating still needed) until the current slot fits again.
    if locked and cap.free[0] < -1e-9:
        def slack(fid):
            j = job_by_flat.get(fid)
            if j and j.urgent:
                return float("-inf")       # P1 urgent hot water is paused last
            return (j.deadline - now) / SLOT - j.need if j else float("inf")
        for fid in sorted(locked, key=slack, reverse=True):
            if cap.free[0] >= -1e-9:
                break
            if 0 in locked[fid]:
                cap.take(locked.pop(fid), -managed[fid].rated_kw)
    planned |= set(locked)

    # 2) P1 urgent hot water first (still only inside free capacity: the budget is never bypassed),
    #    then EDF, then prior delay debt (larger first), then a daily rotating tiebreak.
    jobs.sort(key=lambda j: (not j.urgent, j.deadline, -j.debt, j.tiebreak))
    for j in jobs:
        fid, kw = j.device.flat_id, j.device.rated_kw
        if fid in planned:
            continue
        current = _live(inp.current_plans.get(fid, []), now)
        if j.need == 0:
            # Already heated for this deadline: nothing left to schedule.
            if current:
                result[fid] = [Segment(p.start, p.end, "cancelled") for p in current]
            planned.add(fid)
            continue
        hi = cap.idx(j.deadline - timedelta(minutes=READY_MARGIN_MINUTES)) - 1
        lo = max(cap.idx(j.deadline - timedelta(minutes=LOOKBACK_MINUTES)), 0)
        # Stability: keep the current plan if it still fits (avoids needless commands to devices).
        if current and all(p.status == "scheduled" for p in current):
            idxs = [i for p in current for i in range(max(cap.idx(parse_utc(p.start, "start")), 0),
                                                       cap.idx(parse_utc(p.end, "end")))]
            if len(idxs) >= j.need and all(lo <= i <= hi and cap.fits(i, kw) for i in idxs):
                cap.take(idxs, kw)
                planned.add(fid)
                continue
        # Resuming (some heating done): keep one history segment so the credit survives re-planning,
        # which leaves room for one more block (max two segments).
        history = [Segment(to_iso(t0 - j.done * SLOT), to_iso(t0), "scheduled")] if j.done else []
        blocks = _place(cap, kw, j.need, lo, hi, MAX_SEGMENTS - len(history))
        status = "scheduled"
        if blocks is None:
            blocks = _earliest(cap, kw, j.need, max(lo, 0) if not j.done else 0)
            status = "infeasible"
        if blocks is None:
            continue   # nothing fits even after the deadline window; next tick retries
        if status == "infeasible" and cap.at(blocks[-1][1] + 1) <= j.deadline - timedelta(minutes=READY_MARGIN_MINUTES):
            status = "scheduled"   # earliest window still meets the deadline
        for a, b in blocks:
            cap.take(range(a, b + 1), kw)
        segs = _segments(cap, blocks, status)
        if status == "infeasible":
            # Contract: an infeasible plan is ONE segment whose end is the ETA. When heating resumes right
            # away, the history merges into it (credit kept); after a gap the credit is dropped, which only
            # over-reserves capacity (the thermostat still stops the geyser when the tank is hot).
            if history and segs[0].start == history[0].end:
                segs = [Segment(history[0].start, segs[0].end, status)]
        else:
            segs = history + segs
        if not _same(segs, current):
            result[fid] = segs
        planned.add(fid)

    # 3) Flats with live plans but no remaining request → cancel what is left.
    for fid, plans in inp.current_plans.items():
        if fid in planned or fid not in managed or fid in job_by_flat:
            continue
        live = [p for p in _live(plans, now) if p.status != "cancelled"]
        if live:
            result[fid] = [Segment(p.start, p.end, "cancelled") for p in live]
    return result
