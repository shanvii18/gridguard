"""Upload benchmark Metrics rows (results/metrics.json from simulator/benchmark.py) to the DynamoDB metrics table.
GET /metrics then serves per-mode averages to the UI and the Bedrock report.

Usage:
  .venv/Scripts/python scripts/upload_metrics.py results/metrics.json --profile gridguard [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import sys
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "shared"))
from gridguard_shared.contract import ContractError, Metrics  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file", type=Path)
    ap.add_argument("--profile", default="gridguard")
    ap.add_argument("--region", default="us-east-1")
    ap.add_argument("--table", default="gridguard-dev-metrics")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    rows, errors = [], []
    for i, r in enumerate(json.loads(a.file.read_text(encoding="utf-8"))):
        try:
            rows.append(Metrics.from_dict(r))
        except ContractError as exc:
            errors.append(f"row {i}: {exc}")
    if errors:
        print("Invalid metrics file:\n  " + "\n  ".join(errors[:20]))
        return 1
    print(f"{len(rows)} valid Metrics rows ({len({r.scenario_id for r in rows})} mornings)")
    if a.dry_run:
        return 0
    import boto3
    table = boto3.Session(profile_name=a.profile, region_name=a.region).resource("dynamodb").Table(a.table)
    with table.batch_writer(overwrite_by_pkeys=["scenario_id", "mode"]) as batch:
        for r in rows:
            batch.put_item(Item={k: Decimal(str(v)) if isinstance(v, float) else v for k, v in r.to_dict().items()})
    print(f"Wrote {len(rows)} rows to {a.table}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
