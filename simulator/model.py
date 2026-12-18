"""50-flat building model: storage-geyser physics, building base load + pump, and the three control modes
(unmanaged, individual timers, GridGuard). OWNER: Manas. First version written in Shanvi's session (Dec 17)
so the benchmark and live demo run end-to-end; Manas reviews and tunes the assumptions below.

Every figure here is an editable modelling assumption (playbook: building figures are assumptions, not
measured site data). The same GridGuard scheduler code the AWS Lambda runs is called here, so the benchmark
measures exactly what is deployed.
"""
from __future__ import annotations

import json
import math
import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

from gridguard_shared import scheduler as core
from gridguard_shared.contract import BuildingLoad, Device, Plan, Request, Telemetry
from gridguard_shared.fault import evaluate_stuck_thermostat
from gridguard_shared.physics import SPECIFIC_HEAT_KJ_PER_KG_C, heating_time_s

# ---- editable assumptions ----
LOSS_FACTOR = 1.25            # playbook slide 06
CONFIGURED_INLET_C = 12.0     # what the scheduler assumes
STANDBY_LOSS_C_PER_H = 1.0    # tank cools slowly once heated
ON_TIME_TOLERANCE_C = 2.0     # "hot" = within 2 °C of the requested target at ready-by
BASE_NIGHT_KW = 22.0          # building base load before the morning rush
BASE_MORNING_BUMP_KW = 9.0    # extra base load around 07:15 IST (lifts, lights, kitchens)
PUMP_KW = 5.0                 # water pump (assumption)
FORECAST_MARGIN_KW = 1.0      # GridGuard plans 1 kW below the budget to absorb base-load noise
BUDGET_KW = core.PLANNING_BUDGET_KW
CEILING_KW = core.CEILING_KW

IST = timezone(timedelta(hours=5, minutes=30))
STEP = timedelta(minutes=1)
FLEET_FILE = Path(__file__).resolve().parent / "devices.json"


def load_fleet(path: Path = FLEET_FILE) -> list[Device]:
    return [Device.from_dict(d) for d in json.loads(path.read_text(encoding="utf-8"))]


def to_iso(dt: datetime) -> str:
    return core.to_iso(dt)


# ---------------- scenario (one seeded morning) ----------------
@dataclass
class Scenario:
    seed: int
    day: datetime                       # 00:00 IST of the simulated date, as UTC datetime
    start: datetime                     # simulation start (UTC)
    end: datetime
    ready_by: dict[str, datetime]       # flat → deadline (UTC)
    target_c: dict[str, float]
    real_inlet_c: float
    unmanaged_lead_min: dict[str, float]  # resident switches on this long before (heat time + lead)
    base_kw: list[float]                # per minute from start (actual, with noise)
    base_nominal_kw: list[float]        # the smooth profile a forecaster would know
    pump_kw: list[float]                # per minute

    @property
    def scenario_id(self) -> str:
        return f"morning-{self.seed:03d}"

    def minute(self, t: datetime) -> int:
        return int((t - self.start) / STEP)


def make_scenario(seed: int, fleet: list[Device], day_ist: datetime | None = None,
                  morning_bump_kw: float = BASE_MORNING_BUMP_KW) -> Scenario:
    """`morning_bump_kw` above the default is a stress test: less headroom, so some delays become unavoidable."""
    rng = random.Random(seed)
    day_ist = day_ist or datetime(2026, 12, 21, tzinfo=IST) + timedelta(days=seed % 5)   # weekdays
    start = (day_ist + timedelta(hours=4, minutes=30)).astimezone(timezone.utc)
    end = (day_ist + timedelta(hours=10)).astimezone(timezone.utc)
    n = int((end - start) / STEP)

    ready, target, lead = {}, {}, {}
    for d in fleet:
        # Two morning clusters: school / early shift (≈06:45) and office (≈07:30). Rounded to 5 min.
        mu, sd = (6 * 60 + 45, 15) if rng.random() < 0.4 else (7 * 60 + 30, 15)
        m = min(max(rng.gauss(mu, sd), 5 * 60 + 45), 8 * 60 + 45)
        m = int(round(m / 5) * 5)
        ready[d.flat_id] = (day_ist + timedelta(minutes=m)).astimezone(timezone.utc)
        target[d.flat_id] = rng.choice([55, 55, 55, 50, 60])
        lead[d.flat_id] = rng.uniform(-8, 20)   # negative = switched on too late
    peak_t = 7 * 60 + 15
    nominal, actual = [], []
    for i in range(n):
        ist_min = (start + i * STEP).astimezone(IST)
        mins = ist_min.hour * 60 + ist_min.minute
        v = BASE_NIGHT_KW + morning_bump_kw * math.exp(-((mins - peak_t) / 75) ** 2)
        nominal.append(v)
    noise = 0.0
    for v in nominal:
        noise = 0.9 * noise + rng.gauss(0, 0.35)     # slowly wandering measurement noise
        actual.append(max(0.0, v + noise))
    pump = [0.0] * n
    for _ in range(rng.randint(2, 3)):               # pump runs 2–3 times, 15–25 min each
        s = rng.randint(int(0.15 * n), int(0.75 * n))
        for i in range(s, min(n, s + rng.randint(15, 25))):
            pump[i] = PUMP_KW
    return Scenario(seed, day_ist.astimezone(timezone.utc), start, end, ready, target,
                    CONFIGURED_INLET_C - rng.uniform(0.0, 1.5), lead, actual, nominal, pump)


# ---------------- geyser physics ----------------
@dataclass
class Geyser:
    device: Device
    temp_c: float
    target_c: float
    cycle_kwh: float = 0.0
    kw: float = 0.0
    state: str = "idle"
    faulty: bool = False
    total_kwh: float = 0.0
    satisfied: bool = False

    def step(self, want_heat: bool, inlet_c: float, minutes: float = 1.0) -> None:
        """Advance one step. The thermostat cuts at target and re-arms 3 °C below it; a stuck thermostat
        (injected fault) keeps drawing full power whenever the geyser is powered (here: always)."""
        if self.temp_c >= self.target_c - 1e-9:
            self.satisfied = True
        elif self.temp_c < self.target_c - 3:
            self.satisfied = False
        heat = self.faulty or (want_heat and not self.satisfied)
        if heat:
            kwh = self.device.rated_kw * minutes / 60
            self.temp_c += kwh * 3600 / (self.device.tank_l * SPECIFIC_HEAT_KJ_PER_KG_C * LOSS_FACTOR)
            self.cycle_kwh += kwh
            self.total_kwh += kwh
            self.kw = self.device.rated_kw
        else:
            self.kw = 0.0
            self.temp_c = max(inlet_c, self.temp_c - STANDBY_LOSS_C_PER_H * minutes / 60)
            if self.satisfied:
                self.cycle_kwh = 0.0      # cycle over (contract: energy_kwh is per heating cycle)

    def telemetry_state(self, queued: bool, paused: bool) -> str:
        if self.kw > 0:
            return "override" if self.device.mode == "opt_out" else "heating"
        if paused:
            return "paused"
        return "queued" if queued else "idle"


# ---------------- one morning, one mode ----------------
@dataclass
class RunResult:
    scenario_id: str
    mode: str
    peak_kw: float
    over_limit_min: int
    over_ceiling_min: int
    on_time_pct: float
    kwh: float
    late_flats: dict[str, float] = field(default_factory=dict)   # flat → minutes late
    false_alarms: int = 0
    replans: int = 0
    trace: list[tuple[str, float, float, float]] = field(default_factory=list)   # t, base+pump, geysers, total
    heating: list[list[str]] = field(default_factory=list)   # per minute: flats drawing power (keep_trace only; UI showcase)

    def metrics_row(self) -> dict:
        return {"scenario_id": self.scenario_id, "mode": self.mode, "peak_kw": round(self.peak_kw, 2),
                "over_limit_min": self.over_limit_min, "on_time_pct": round(self.on_time_pct, 1),
                "kwh": round(self.kwh, 2)}


def _timer_start(deadline: datetime, minutes_needed: float) -> datetime:
    """Individual timers: residents set a round time (on the half hour) that leaves ≥15 min spare."""
    t = deadline - timedelta(minutes=minutes_needed + 15)
    ist = t.astimezone(IST)
    floored = ist.replace(minute=0 if ist.minute < 30 else 30, second=0, microsecond=0)
    return floored.astimezone(timezone.utc)


def simulate(sc: Scenario, fleet: list[Device], mode: str, delay_debt: dict[str, float] | None = None,
             keep_trace: bool = False) -> RunResult:
    assert mode in ("unmanaged", "timer", "gridguard")
    geysers = {d.flat_id: Geyser(d, sc.real_inlet_c, sc.target_c[d.flat_id]) for d in fleet}
    need_min = {d.flat_id: heating_time_s(d.tank_l, CONFIGURED_INLET_C, sc.target_c[d.flat_id], d.rated_kw) / 60
                for d in fleet}
    switch_on = {}
    for d in fleet:
        dl = sc.ready_by[d.flat_id]
        if mode == "unmanaged" or d.mode == "opt_out":
            switch_on[d.flat_id] = dl - timedelta(minutes=need_min[d.flat_id] + sc.unmanaged_lead_min[d.flat_id])
        elif mode == "timer":
            switch_on[d.flat_id] = _timer_start(dl, need_min[d.flat_id])

    requests = [Request(f"{sc.scenario_id}-{d.flat_id}", d.flat_id, to_iso(sc.ready_by[d.flat_id]),
                        sc.target_c[d.flat_id], [], "normal") for d in fleet]
    plans: dict[str, list[Plan]] = {}
    versions = {d.flat_id: 0 for d in fleet}
    n = int((sc.end - sc.start) / STEP)
    peak, over, over_ceiling, replans, false_alarms = 0.0, 0, 0, 0, 0
    temp_at_deadline: dict[str, float] = {}
    first_hot: dict[str, datetime] = {}
    trace = []
    heating_now: list[list[str]] = []
    prev_pump = None
    was_on: dict[str, bool] = {}

    def replan(t: datetime, reason: str, i: int) -> None:
        nonlocal replans
        replans += 1
        tel = {f: Telemetry(to_iso(t), f, g.kw, g.telemetry_state(False, False), round(g.cycle_kwh, 3), "simulator")
               for f, g in geysers.items()}
        b = BuildingLoad(to_iso(t), round(sc.base_kw[i] + FORECAST_MARGIN_KW, 2), sc.pump_kw[i], 0.0, "simulator")
        # Forecaster: smooth daily profile, corrected by how far the measured base is from it right now
        # (the deviation fades over ~30 min), plus a 1 kW safety margin; a running pump is assumed to
        # continue for 20 min. The Lambda has no profile yet and uses the measured load for every slot.
        forecast = {}
        bias = sc.base_kw[i] - sc.base_nominal_kw[i]
        for k in range(1, 12 * 8):
            slot = core.floor_slot(t) + k * core.SLOT
            j = min(max(sc.minute(slot), 0), n - 1)
            forecast[to_iso(slot)] = (sc.base_nominal_kw[j] + bias * math.exp(-k / 6) + FORECAST_MARGIN_KW
                                      + (sc.pump_kw[i] if k <= 4 else 0.0))
        devices = [Device(d.flat_id, d.tank_l, d.rated_kw, d.mode, versions[d.flat_id]) for d in fleet]
        out = core.plan_building(core.SchedulerInput(
            now=to_iso(t), reason=reason, devices=devices, requests=requests, building=b, telemetry=tel,
            current_plans=plans, forecast_kw=forecast, delay_debt=delay_debt or {}, inlet_c=CONFIGURED_INLET_C))
        for f, segs in out.items():
            versions[f] += 1
            plans[f] = [Plan(f, s.start, s.end, versions[f], max(x.end for x in segs), s.status) for s in segs]

    for i in range(n):
        t = sc.start + i * STEP
        if mode == "gridguard":
            pump_changed = prev_pump is not None and sc.pump_kw[i] != prev_pump
            # D3: replan at once when the pump switches or an uncontrolled geyser (opted out) starts drawing.
            uncontrolled_started = any(g.device.mode == "opt_out" and g.kw > 0 and not was_on.get(f)
                                       for f, g in geysers.items())
            if pump_changed or uncontrolled_started:
                replan(t, "building_load_change", i)
            elif t.minute % core.SLOT_MINUTES == 0:
                replan(t, "tick", i)
        prev_pump = sc.pump_kw[i]
        was_on = {f: g.kw > 0 for f, g in geysers.items()}

        for f, g in geysers.items():
            dl = sc.ready_by[f]
            if mode == "gridguard" and g.device.mode == "managed":
                live = [p for p in plans.get(f, []) if p.status != "cancelled"]
                in_seg = any(core.parse_utc(p.start, "s") <= t < core.parse_utc(p.end, "e") for p in live)
                want = in_seg and t < dl + timedelta(hours=core.ETA_SEARCH_HOURS)
            else:
                want = switch_on[f] <= t < dl + timedelta(minutes=30)
            g.step(want, sc.real_inlet_c)
            if g.temp_c >= g.target_c - ON_TIME_TOLERANCE_C and f not in first_hot and t >= dl - timedelta(hours=2):
                first_hot[f] = t
            if t == dl:
                temp_at_deadline[f] = g.temp_c
            if g.kw > 0:   # D1 check on every sample (no fault injected here → any flag is a false alarm)
                r = evaluate_stuck_thermostat(tank_l=g.device.tank_l, rated_kw=g.device.rated_kw,
                                              inlet_c=CONFIGURED_INLET_C, target_c=g.target_c,
                                              cycle_energy_kwh=g.cycle_kwh, kw=g.kw, state="heating",
                                              loss_factor=LOSS_FACTOR)
                false_alarms += int(r.suspected)

        geysers_kw = sum(g.kw for g in geysers.values())
        uncontrolled = sc.base_kw[i] + sc.pump_kw[i]
        total = uncontrolled + geysers_kw
        peak = max(peak, total)
        over += total > BUDGET_KW + 1e-9
        over_ceiling += total > CEILING_KW + 1e-9
        if keep_trace:
            trace.append((to_iso(t), round(uncontrolled, 2), round(geysers_kw, 2), round(total, 2)))
            heating_now.append(sorted(f for f, g in geysers.items() if g.kw > 0))

    late = {}
    on_time = 0
    for f, g in geysers.items():
        hot = first_hot.get(f)
        ok = (hot is not None and hot <= sc.ready_by[f]) or \
            temp_at_deadline.get(f, g.temp_c) >= g.target_c - ON_TIME_TOLERANCE_C
        on_time += ok
        if not ok:
            late[f] = round(((hot or sc.end) - sc.ready_by[f]) / timedelta(minutes=1), 1)
    return RunResult(sc.scenario_id, mode, peak, over, over_ceiling, 100.0 * on_time / len(geysers),
                     sum(g.total_kwh for g in geysers.values()), late, false_alarms, replans, trace, heating_now)


def fault_detection_latency_min(device: Device, target_c: float, real_inlet_c: float, sample_min: float = 1.0) -> float | None:
    """Stuck thermostat from cold: minutes between when a healthy cycle would end and the first alarm (D1)."""
    g = Geyser(device, real_inlet_c, target_c, faulty=True)
    healthy_end = heating_time_s(device.tank_l, real_inlet_c, target_c, device.rated_kw, LOSS_FACTOR) / 60
    t = 0.0
    while t < 6 * 60:
        g.step(True, real_inlet_c, sample_min)
        t += sample_min
        r = evaluate_stuck_thermostat(tank_l=device.tank_l, rated_kw=device.rated_kw, inlet_c=CONFIGURED_INLET_C,
                                      target_c=target_c, cycle_energy_kwh=g.cycle_kwh, kw=g.kw, state="heating",
                                      loss_factor=LOSS_FACTOR)
        if r.suspected:
            return round(t - healthy_end, 1)
    return None
