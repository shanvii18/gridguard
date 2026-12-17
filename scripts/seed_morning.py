"""Seed a "morning rush" of hot-water requests so the live building lights up (demo + video).

Writes one-off ready-by requests for N managed flats (opted-out flats are skipped) into the DynamoDB
Requests table, in two clusters like a real morning, then asks the Scheduler Lambda to replan once.
The scheduler then staggers the geysers under the 68 kW budget; flats that cannot fit get an ETA.

Requests are validated against the data contract (Request) exactly like POST /requests.
Run the live simulator (simulator/run_live.py) at the same time to see the building react.

Usage:
  .venv/Scripts/python scripts/seed_morning.py --dry-run                 # print the plan, write nothing
  .venv/Scripts/python scripts/seed_morning.py --profile default         # write + trigger one replan
Options: --flats 30 --first-in 45 --second-in 75 (minutes from now), --target-c 55

Cost: N DynamoDB writes + 1 Lambda invoke (well inside the free tier).
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "shared"))
from gridguard_shared.contract import Request  # noqa: E402


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_requests(devices: list[dict], n: int, first_in: int, second_in: int, target_c: float,
                   now: datetime) -> list[Request]:
    """First half of the chosen flats → cluster 1, the rest → cluster 2. Spread ±10 min inside each."""
    managed = [d["flat_id"] for d in devices if d.get("mode", "managed") == "managed"]
    chosen = managed[:n] if n <= len(managed) else managed
    # interleave floors so both clusters light up the whole tower, not one half
    chosen = chosen[0::2] + chosen[1::2]
    half = (len(chosen) + 1) // 2
    out = []
    for i, flat in enumerate(chosen):
        base = first_in if i < half else second_in
        offset = ((i % half) % 5) * 5 - 10          # -10, -5, 0, +5, +10 minutes
        ready = (now + timedelta(minutes=base + offset)).replace(second=0, microsecond=0)
        out.append(Request.from_dict({"flat_id": flat, "ready_by": iso(ready), "target_c": target_c,
                                      "repeat_days": [], "priority": "normal"}))
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--devices", type=Path, default=ROOT / "simulator" / "devices.json")
    ap.add_argument("--flats", type=int, default=30)
    ap.add_argument("--first-in", type=int, default=45, help="minutes from now for the first cluster")
    ap.add_argument("--second-in", type=int, default=75, help="minutes from now for the second cluster")
    ap.add_argument("--target-c", type=float, default=55)
    ap.add_argument("--profile", default="default")
    ap.add_argument("--region", default="us-east-1")
    ap.add_argument("--table", default="gridguard-dev-requests")
    ap.add_argument("--scheduler", default="gridguard-dev-scheduler")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    if not 1 <= args.flats <= 50:
        ap.error("--flats must be 1..50")
    if not 15 <= args.first_in <= args.second_in <= 24 * 60:
        ap.error("need 15 <= --first-in <= --second-in (minutes); ready-by must leave time to heat")

    devices = json.loads(args.devices.read_text(encoding="utf-8"))
    now = datetime.now(timezone.utc)
    reqs = build_requests(devices, args.flats, args.first_in, args.second_in, args.target_c, now)
    ist = timezone(timedelta(hours=5, minutes=30))
    for r in reqs:
        t = datetime.strptime(r.ready_by, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone(ist)
        print(f"  {r.flat_id}  ready by {t:%H:%M} IST  ({r.target_c:.0f} C)")
    print(f"{len(reqs)} requests for {len({r.flat_id for r in reqs})} flats "
          f"(peak if all heated at once ~ {2 * len(reqs)} kW of geysers; the scheduler keeps the building under 68 kW)")
    if args.dry_run:
        print("dry run: nothing written")
        return 0

    import boto3
    session = boto3.Session(profile_name=args.profile, region_name=args.region)
    table = session.resource("dynamodb").Table(args.table)
    with table.batch_writer() as batch:
        for r in reqs:
            item = {k: (Decimal(str(v)) if isinstance(v, float) else v) for k, v in r.to_dict().items()}
            batch.put_item(Item=item)
    print(f"wrote {len(reqs)} requests to {args.table}")
    session.client("lambda").invoke(FunctionName=args.scheduler, InvocationType="Event",
                                    Payload=json.dumps({"reason": "new_request"}).encode())
    print(f"asked {args.scheduler} to replan (async); plans appear on the site within a few seconds")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
