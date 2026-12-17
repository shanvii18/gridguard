"""scripts/seed_morning.py: builds valid contract requests, skips opted-out flats, two clusters."""
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("seed_morning", ROOT / "scripts" / "seed_morning.py")
sm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sm)

DEVICES = json.loads((ROOT / "simulator" / "devices.json").read_text(encoding="utf-8"))
NOW = datetime(2026, 12, 18, 1, 0, tzinfo=timezone.utc)


def test_thirty_managed_flats_in_two_clusters():
    reqs = sm.build_requests(DEVICES, 30, 45, 75, 55, NOW)
    flats = [r.flat_id for r in reqs]
    assert len(reqs) == 30 and len(set(flats)) == 30
    opted_out = {d["flat_id"] for d in DEVICES if d["mode"] == "opt_out"}
    assert not opted_out & set(flats)
    mins = sorted(round((datetime.strptime(r.ready_by, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc) - NOW).total_seconds() / 60)
                  for r in reqs)
    assert mins[0] >= 35 and mins[-1] <= 85
    assert sum(m <= 55 for m in mins) == 15
    assert all(r.repeat_days == [] and r.target_c == 55 for r in reqs)


def test_dry_run_writes_nothing(capsys):
    assert sm.main(["--dry-run", "--flats", "5"]) == 0
    assert "dry run" in capsys.readouterr().out
