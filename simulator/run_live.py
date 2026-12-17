"""Live simulator: 50 virtual geysers + building load ↔ AWS IoT Core (feature B, playbook slides 04, 09, 10).

Publishes every step (default: 1 simulated minute per 60 real seconds):
  gridguard/telemetry/{flat_id}   Telemetry  {timestamp, flat_id, kw, state, energy_kwh, source}
  gridguard/building              BuildingLoad {timestamp, base_kw, pump_kw, other_kw, source}
                                  (also immediately when the pump switches, Decision D3)
Listens to:
  gridguard/cmd/{flat_id}         versioned plan: cache it, reject stale versions, heat only inside segments,
                                  after valid_until with no newer plan defer unplanned heating (slide 09)
  gridguard/demo                  pump_on/off, inject/clear_fault, cloud_disconnect/reconnect

Offline (demo "cloud_disconnect"): nothing is published and commands are ignored, as if the network were down.
Geysers keep following their still-valid cached plans under a conservative local budget (planning budget −
last known uncontrolled load − 2 kW margin); anything that does not fit waits. On "cloud_reconnect" every
flat and the building publish at once and the cloud replans (POST /demo cloud_reconnect).
Safety: the demo channel stays subscribed while "offline", and offline ends by itself after --offline-max min.

Usage (repo root; needs IoT values in .env and the certificate in certs/):
  .venv/Scripts/python simulator/run_live.py --minutes 10              # live, stops after 10 min
  .venv/Scripts/python simulator/run_live.py --dry-run --minutes 3     # no AWS: prints messages
Never leave it running unattended: ~51 messages and ~51 Lambda calls per simulated minute.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import signal
import sys
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "shared"))
sys.path.insert(0, str(ROOT / "simulator"))

from gridguard_shared.contract import (  # noqa: E402
    DEMO_ACTIONS, ContractError, Device, parse_utc,
)
from model import (  # noqa: E402
    BASE_MORNING_BUMP_KW, BASE_NIGHT_KW, BUDGET_KW, CONFIGURED_INLET_C, IST, PUMP_KW, Geyser, load_fleet, to_iso,
)

DEFAULT_TARGET_C = 55.0          # the plan command carries no temperature; the scheduler plans for 55 °C by default
OFFLINE_MARGIN_KW = 2.0          # extra safety margin for the local budget while the cloud is unreachable
USE_AFTER_MIN = 10               # someone showers 10 min after a heating segment ends → tank refills cold
USE_DROP_TO_C = CONFIGURED_INLET_C + 6
ACTIVE_STATUSES = {"scheduled", "active"}


def base_kw_at(now: datetime, rng: random.Random) -> float:
    """Base load (lifts, lights, kitchens): night level + a morning bump around 07:15 IST, small noise."""
    ist = now.astimezone(IST)
    minute = ist.hour * 60 + ist.minute
    bump = BASE_MORNING_BUMP_KW * math.exp(-((minute - 435) ** 2) / (2 * 55 ** 2))
    return round(max(0.0, BASE_NIGHT_KW + bump + rng.uniform(-0.6, 0.6)), 2)


@dataclass
class CachedPlan:
    version: int
    valid_until: datetime
    mode: str
    segments: list[tuple[datetime, datetime, str]]


@dataclass
class LiveBuilding:
    """All live behaviour except the network. Deterministic for a given seed (tests use it directly)."""
    fleet: list[Device]
    seed: int = 7
    geysers: dict[str, Geyser] = field(init=False)
    plans: dict[str, CachedPlan] = field(init=False, default_factory=dict)
    pump_on: bool = False
    online: bool = True
    offline_since: datetime | None = None
    last_uncontrolled_kw: float = BASE_NIGHT_KW
    use_at: dict[str, datetime] = field(init=False, default_factory=dict)
    log: Callable[[str], None] = print

    def __post_init__(self) -> None:
        self.rng = random.Random(self.seed)
        self.geysers = {d.flat_id: Geyser(d, temp_c=CONFIGURED_INLET_C + self.rng.uniform(0, 4), target_c=DEFAULT_TARGET_C)
                        for d in self.fleet}

    # ---------- incoming ----------
    def on_command(self, msg: dict[str, Any]) -> str:
        """gridguard/cmd/{flat}. Returns accepted | stale | duplicate | ignored_offline | invalid."""
        if not self.online:
            return "ignored_offline"
        try:
            flat = msg["flat_id"]
            if flat not in self.geysers:
                raise ContractError("unknown flat")
            version = int(msg["version"])
            valid_until = parse_utc(msg["valid_until"], "valid_until")
            mode = msg.get("mode", "managed")
            if mode not in ("managed", "opt_out"):
                raise ContractError("bad mode")
            segs = [(parse_utc(s["start"], "start"), parse_utc(s["end"], "end"), s.get("status", "scheduled"))
                    for s in msg.get("segments", [])]
        except (KeyError, TypeError, ValueError) as e:
            self.log(f"cmd rejected (invalid): {e}")
            return "invalid"
        held = self.plans.get(flat)
        if held and version < held.version:
            self.log(f"cmd {flat} v{version} rejected: stale (holding v{held.version})")
            return "stale"
        if held and version == held.version:
            return "duplicate"
        self.plans[flat] = CachedPlan(version, valid_until, mode, segs)
        g = self.geysers[flat]
        g.device = Device(flat, g.device.tank_l, g.device.rated_kw, mode, version)
        return "accepted"

    def on_demo(self, msg: dict[str, Any], now: datetime) -> str | None:
        """gridguard/demo. Returns the action handled, or None."""
        action, flat = msg.get("action"), msg.get("flat_id")
        if action not in DEMO_ACTIONS:
            return None
        if action == "cloud_reconnect":
            self.online, self.offline_since = True, None
            return action
        if action == "cloud_disconnect":
            self.online, self.offline_since = False, now
            return action
        if not self.online:
            return None                       # the network is "down": other demo actions can't arrive
        if action in ("pump_on", "pump_off"):
            self.pump_on = action == "pump_on"
        elif action in ("inject_fault", "clear_fault") and flat in self.geysers:
            self.geysers[flat].faulty = action == "inject_fault"
        else:
            return None                       # "replan" is handled in the cloud
        return action

    # ---------- decisions ----------
    def _segment_now(self, flat: str, now: datetime) -> tuple[bool, bool]:
        """(inside an active segment now, has an upcoming active segment) for a still-valid cached plan."""
        p = self.plans.get(flat)
        if not p or p.mode != "managed" or now >= p.valid_until:
            return False, False
        inside = any(s <= now < e and st in ACTIVE_STATUSES for s, e, st in p.segments)
        upcoming = any(now < s and st in ACTIVE_STATUSES for s, e, st in p.segments)
        return inside, upcoming

    def _opted_out(self, flat: str) -> bool:
        p = self.plans.get(flat)
        return (p.mode if p else self.geysers[flat].device.mode) == "opt_out"

    def step(self, now: datetime, minutes: float = 1.0) -> tuple[list[dict], dict]:
        """Advance physics by `minutes` ending at `now`. Returns (telemetry messages, building message)."""
        base = base_kw_at(now, self.rng)
        pump = PUMP_KW if self.pump_on else 0.0
        want: dict[str, bool] = {}
        queued: dict[str, bool] = {}
        for flat, g in self.geysers.items():
            if self._opted_out(flat):
                want[flat], queued[flat] = True, False          # own thermostat: heats whenever below target
                continue
            inside, upcoming = self._segment_now(flat, now)
            want[flat], queued[flat] = inside, upcoming and not inside

        paused: set[str] = set()
        if not self.online:
            # conservative local budget: only what fits under budget − last known uncontrolled − margin
            room = max(0.0, BUDGET_KW - self.last_uncontrolled_kw - OFFLINE_MARGIN_KW)
            room -= sum(g.device.rated_kw for f, g in self.geysers.items() if self._opted_out(f) and not g.satisfied)
            order = sorted((f for f, w in want.items() if w and not self._opted_out(f)),
                           key=lambda f: min((e for s, e, st in self.plans[f].segments if s <= now < e), default=now))
            for f in order:
                kw = self.geysers[f].device.rated_kw
                if kw <= room + 1e-9:
                    room -= kw
                else:
                    want[f] = False
                    paused.add(f)

        telemetry = []
        ts = to_iso(now)
        for flat, g in self.geysers.items():
            g.step(want[flat], CONFIGURED_INLET_C, minutes)
            # water use: shortly after a planned heat-up ends, the tank is used and refills cold
            p = self.plans.get(flat)
            if p:
                for s, e, st in p.segments:
                    if st in ACTIVE_STATUSES and e <= now and flat not in self.use_at and now - e < timedelta(minutes=5):
                        self.use_at[flat] = e + timedelta(minutes=USE_AFTER_MIN)
            if flat in self.use_at and now >= self.use_at[flat]:
                g.temp_c = min(g.temp_c, USE_DROP_TO_C)
                g.satisfied = False
                del self.use_at[flat]
            state = g.telemetry_state(queued[flat], flat in paused)
            telemetry.append({"timestamp": ts, "flat_id": flat, "kw": round(g.kw, 3), "state": state,
                              "energy_kwh": round(g.cycle_kwh, 4), "source": "simulator"})

        if self.online:
            self.last_uncontrolled_kw = base + pump
        building = {"timestamp": ts, "base_kw": base, "pump_kw": pump, "other_kw": 0.0, "source": "simulator"}
        return telemetry, building

    def building_now(self, now: datetime) -> dict:
        """Out-of-step BuildingLoad (pump switched): same base model, current pump state."""
        return {"timestamp": to_iso(now), "base_kw": base_kw_at(now, self.rng),
                "pump_kw": PUMP_KW if self.pump_on else 0.0, "other_kw": 0.0, "source": "simulator"}


# ---------------- network ----------------
def load_env(path: Path = ROOT / ".env") -> None:
    """Minimal .env reader (KEY=VALUE lines); real environment variables win. Values are never printed."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


class Mqtt:
    """Thin wrapper over the AWS IoT Device SDK v2 (awsiotsdk, Apache-2.0)."""

    def __init__(self, endpoint: str, client_id: str, cert: str, key: str, ca: str, on_message: Callable[[str, dict], None]):
        from awscrt import mqtt
        from awsiot import mqtt_connection_builder
        self._mqtt = mqtt
        self.conn = mqtt_connection_builder.mtls_from_path(
            endpoint=endpoint, cert_filepath=cert, pri_key_filepath=key, ca_filepath=ca,
            client_id=client_id, clean_session=True, keep_alive_secs=30)
        self.on_message = on_message

    def start(self) -> None:
        self.conn.connect().result(timeout=20)
        for topic in ("gridguard/cmd/+", "gridguard/demo"):
            fut, _ = self.conn.subscribe(topic=topic, qos=self._mqtt.QoS.AT_LEAST_ONCE, callback=self._cb)
            fut.result(timeout=20)

    def _cb(self, topic: str, payload: bytes, **_: Any) -> None:
        try:
            self.on_message(topic, json.loads(payload))
        except json.JSONDecodeError:
            print(f"ignored non-JSON message on {topic}")

    def publish(self, topic: str, msg: dict) -> None:
        self.conn.publish(topic=topic, payload=json.dumps(msg), qos=self._mqtt.QoS.AT_MOST_ONCE)

    def stop(self) -> None:
        self.conn.disconnect().result(timeout=10)


class Printer:
    """--dry-run: print instead of publishing."""

    def __init__(self, verbose: bool):
        self.verbose = verbose

    def start(self) -> None:
        print("dry run: not connecting to AWS")

    def publish(self, topic: str, msg: dict) -> None:
        if self.verbose or topic == "gridguard/building":
            print(topic, json.dumps(msg))

    def stop(self) -> None:
        pass


def run(args: argparse.Namespace) -> int:
    building = LiveBuilding(load_fleet(), seed=args.seed)
    lock = threading.Lock()
    clock = {"now": datetime.now(timezone.utc).replace(second=0, microsecond=0)}

    def sim_now() -> datetime:
        return clock["now"]

    def handle(topic: str, msg: dict) -> None:
        with lock:
            if topic.startswith("gridguard/cmd/"):
                result = building.on_command(msg)
                if result in ("accepted", "stale"):
                    print(f"cmd {msg.get('flat_id')} v{msg.get('version')}: {result}")
            elif topic == "gridguard/demo":
                action = building.on_demo(msg, sim_now())
                if action:
                    print(f"demo: {action}{' ' + msg['flat_id'] if msg.get('flat_id') else ''}")
                if action in ("pump_on", "pump_off") and building.online:
                    net.publish("gridguard/building", building.building_now(sim_now()))   # D3: at once
                if action == "cloud_reconnect":
                    flush_all()

    if args.dry_run:
        net: Any = Printer(args.verbose)
    else:
        need = ["IOT_ENDPOINT", "IOT_CERT_PATH", "IOT_PRIVATE_KEY_PATH", "IOT_ROOT_CA_PATH"]
        missing = [k for k in need if not os.environ.get(k)]
        if missing:
            print(f"missing in .env: {', '.join(missing)} (see docs/aws-keys-checklist.md)")
            return 2
        client_id = os.environ.get("IOT_CLIENT_ID", "gridguard-sim-01")
        if not client_id.startswith("gridguard-sim-"):
            print("IOT_CLIENT_ID must start with gridguard-sim- (IoT policy)")
            return 2
        paths = {k: str((ROOT / os.environ[k]).resolve()) for k in need[1:]}
        net = Mqtt(os.environ["IOT_ENDPOINT"], client_id, paths["IOT_CERT_PATH"], paths["IOT_PRIVATE_KEY_PATH"],
                   paths["IOT_ROOT_CA_PATH"], handle)

    last: dict[str, Any] = {"telemetry": [], "building": None}

    def flush_all() -> None:
        tel, b = building.step(sim_now(), 0.0)
        for t in tel:
            net.publish(f"gridguard/telemetry/{t['flat_id']}", t)
        net.publish("gridguard/building", b)

    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    net.start()
    print(f"running {args.minutes} simulated min, 1 step = {args.step_seconds} s real "
          f"({len(building.geysers)} flats + building). Ctrl+C stops.")
    end_at = clock["now"] + timedelta(minutes=args.minutes)
    try:
        while not stop.is_set() and clock["now"] < end_at:
            with lock:
                clock["now"] += timedelta(minutes=1)
                now = clock["now"]
                if not building.online and building.offline_since and \
                        now - building.offline_since >= timedelta(minutes=args.offline_max):
                    building.on_demo({"action": "cloud_reconnect"}, now)
                    print("offline limit reached: reconnecting")
                tel, b = building.step(now, 1.0)
                if building.online:
                    for t in tel:
                        net.publish(f"gridguard/telemetry/{t['flat_id']}", t)
                    net.publish("gridguard/building", b)
                heating = sum(1 for t in tel if t["kw"] > 0)
                total = b["base_kw"] + b["pump_kw"] + sum(t["kw"] for t in tel)
                print(f"{now.astimezone(IST):%H:%M} IST  {'online ' if building.online else 'OFFLINE'}  "
                      f"heating {heating:2d}  load {total:5.1f} kW  pump {'ON' if building.pump_on else 'off'}")
            stop.wait(args.step_seconds)
    finally:
        net.stop()
        print("stopped")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--minutes", type=int, default=10, help="simulated minutes to run, then stop (default 10)")
    ap.add_argument("--step-seconds", type=float, default=60.0, help="real seconds per simulated minute (default 60)")
    ap.add_argument("--offline-max", type=int, default=10, help="auto-reconnect after this many offline minutes")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--dry-run", action="store_true", help="don't connect to AWS; print messages")
    ap.add_argument("--verbose", action="store_true", help="with --dry-run, print every telemetry message")
    args = ap.parse_args(argv)
    if args.minutes < 1 or args.minutes > 240:
        ap.error("--minutes must be 1..240 (never leave it running unattended)")
    load_env()
    return run(args)


if __name__ == "__main__":
    raise SystemExit(main())
