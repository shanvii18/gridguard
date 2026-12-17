from decimal import Decimal

import pytest

import ingest_handler as ingest


class ConditionalFail(Exception):
    response = {"Error": {"Code": "ConditionalCheckFailedException"}}


class FakeTable:
    """Minimal in-memory DynamoDB table keyed by (pk, sk)."""

    def __init__(self, pk="flat_id", sk=None, items=()):
        self.pk, self.sk, self.items, self.puts = pk, sk, {}, []
        for i in items:
            self.items[self._key(i)] = dict(i)

    def _key(self, d):
        return (d[self.pk], d.get(self.sk)) if self.sk else (d[self.pk], None)

    def put_item(self, Item, ConditionExpression=None):
        assert not any(isinstance(v, float) for v in Item.values()), "floats must be Decimal"
        if ConditionExpression and self._key(Item) in self.items:
            raise ConditionalFail()
        self.items[self._key(Item)] = dict(Item)
        self.puts.append(Item)

    def get_item(self, Key):
        item = self.items.get(self._key(Key))
        return {"Item": item} if item else {}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues):
        item = self.items[self._key(Key)]
        item.update(last_seen=ExpressionAttributeValues[":ts"], energy_kwh=ExpressionAttributeValues[":e"])

    def delete_item(self, Key, ReturnValues=None):
        old = self.items.pop(self._key(Key), None)
        return {"Attributes": old} if old else {}

    def query(self, KeyConditionExpression, ExpressionAttributeValues, ProjectionExpression=None):
        f = ExpressionAttributeValues[":f"]
        return {"Items": [v for (pk, _), v in self.items.items() if pk == f]}

    def open_alerts(self):
        return [v for (pk, sk), v in self.items.items() if sk == "OPEN"]

    def history(self):
        return [v for (pk, sk), v in self.items.items() if sk != "OPEN"]


@pytest.fixture
def tables():
    t = {
        "telemetry": FakeTable(sk="timestamp"),
        "devices": FakeTable(items=[{"flat_id": "F01", "tank_l": Decimal("15"), "rated_kw": Decimal("2"),
                                     "mode": "managed", "plan_version": 0}]),
        "requests": FakeTable(sk="request_id"),
        "alerts": FakeTable(sk="alert_key"),
    }
    ingest.set_tables(**t)
    return t


def msg(minute=0, **kw):
    m = {"timestamp": f"2026-12-17T02:{minute:02d}:00Z", "flat_id": "F01", "kw": 2.0, "state": "heating",
         "energy_kwh": 0.5, "source": "simulator", "topic_flat_id": "F01"}
    m.update(kw)
    return m


def test_normal_message_stored_with_ttl(tables):
    assert ingest.handler(msg()) == {"ok": 1, "rejected": 0, "alerts_opened": 0}
    item = tables["telemetry"].puts[0]
    assert item["expires_at"] > 0 and "topic_flat_id" not in item
    assert set(item) == {"timestamp", "flat_id", "kw", "state", "energy_kwh", "source", "expires_at"}


def test_invalid_and_topic_mismatch_rejected(tables):
    out = ingest.handler([msg(flat_id="F99"), msg(topic_flat_id="F02"), msg(source=None)])
    assert out == {"ok": 0, "rejected": 3, "alerts_opened": 0}
    assert tables["telemetry"].puts == []


def test_full_normal_cycle_never_alerts(tables):
    # 15 L, 12→55 °C at 2 kW: modelled cycle ≈ 0.94 kWh over ~28 min (5-min telemetry)
    for i, e in enumerate([0.17, 0.33, 0.50, 0.67, 0.83, 0.94]):
        ingest.handler(msg(minute=i * 5, energy_kwh=e))
    ingest.handler(msg(minute=30, state="idle", kw=0.0, energy_kwh=0.94))
    assert tables["alerts"].items == {}


def test_stuck_thermostat_one_alert_per_episode_then_resolved(tables):
    # threshold for 15 L @ 55 °C ≈ 1.22 kWh; stuck geyser keeps drawing 2 kW
    out = ingest.handler([msg(minute=35, energy_kwh=1.25), msg(minute=40, energy_kwh=1.42),
                          msg(minute=45, energy_kwh=1.58)])
    assert out["alerts_opened"] == 1
    [open_alert] = tables["alerts"].open_alerts()
    assert open_alert["status"] == "open" and open_alert["opened_at"] == "2026-12-17T02:35:00Z"
    assert open_alert["last_seen"] == "2026-12-17T02:45:00Z"
    # resident/admin cuts power → idle → alert moves to history
    ingest.handler(msg(minute=50, state="idle", kw=0.0, energy_kwh=1.58))
    assert tables["alerts"].open_alerts() == []
    [hist] = tables["alerts"].history()
    assert hist["status"] == "resolved" and hist["resolved_at"] == "2026-12-17T02:50:00Z" and hist["expires_at"]


def test_60c_request_does_not_false_alarm(tables):
    # Regression: with the literal fixed 12→55 °C threshold (~0.98 kWh) this normal 60 °C cycle alarmed.
    tables["requests"].put_item(Item={"flat_id": "F01", "request_id": "r1", "target_c": Decimal("60")})
    ingest.set_tables(**tables)  # clear cache
    ingest.handler(msg(energy_kwh=1.05))  # normal 15 L 12→60 °C cycle ≈ 1.05 kWh
    assert tables["alerts"].items == {}


def test_high_energy_but_low_power_is_not_fault(tables):
    ingest.handler(msg(energy_kwh=1.5, kw=1.0))
    assert tables["alerts"].items == {}


def test_unregistered_device_still_stored(tables):
    ingest.handler(msg(flat_id="F02", topic_flat_id="F02"))
    assert len(tables["telemetry"].puts) == 1 and tables["alerts"].items == {}
