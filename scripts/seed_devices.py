"""Register the simulated fleet in the DynamoDB Devices table (validated against the data contract).

The fleet itself (tank sizes, ratings) is Manas's simulator config. This script only loads it.
Input: a JSON list of Device objects, e.g. simulator/devices.json:
  [{"flat_id": "F01", "tank_l": 15, "rated_kw": 2, "mode": "managed", "plan_version": 0}, ...]

Usage:
  .venv/Scripts/python scripts/seed_devices.py simulator/devices.json --profile gridguard [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import sys
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "shared"))
from gridguard_shared.contract import ContractError, Device  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file", type=Path)
    ap.add_argument("--profile", default="gridguard")
    ap.add_argument("--region", default="us-east-1")
    ap.add_argument("--table", default="gridguard-dev-devices")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    raw = json.loads(args.file.read_text(encoding="utf-8"))
    devices, errors = [], []
    for i, d in enumerate(raw):
        try:
            devices.append(Device.from_dict(d))
        except ContractError as exc:
            errors.append(f"item {i}: {exc}")
    ids = [d.flat_id for d in devices]
    if len(set(ids)) != len(ids):
        errors.append("duplicate flat_id values")
    if errors:
        print("Invalid fleet file:\n  " + "\n  ".join(errors))
        return 1
    print(f"{len(devices)} valid devices ({sum(d.mode == 'opt_out' for d in devices)} opted out)")
    if args.dry_run:
        return 0

    import boto3
    table = boto3.Session(profile_name=args.profile, region_name=args.region).resource("dynamodb").Table(args.table)
    with table.batch_writer() as batch:
        for d in devices:
            batch.put_item(Item={k: Decimal(str(v)) if isinstance(v, float) else v for k, v in d.to_dict().items()})
    print(f"Wrote {len(devices)} devices to {args.table}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
