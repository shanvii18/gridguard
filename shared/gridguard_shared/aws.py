"""Thin AWS helpers shared by all Lambdas: lazy boto3 clients + test injection.

Tests call `use_fakes(tables={...}, lambda_client=..., iot_client=...)`; production code never does.
"""
from __future__ import annotations

import json
import logging
import os
from decimal import Decimal
from typing import Any

log = logging.getLogger(__name__)

TABLE_ENV = {
    "devices": "TABLE_DEVICES", "telemetry": "TABLE_TELEMETRY", "requests": "TABLE_REQUESTS",
    "plans": "TABLE_PLANS", "metrics": "TABLE_METRICS", "alerts": "TABLE_ALERTS",
}

_tables: dict[str, Any] = {}
_clients: dict[str, Any] = {}


def use_fakes(tables: dict[str, Any] | None = None, lambda_client: Any = None, iot_client: Any = None,
              bedrock_client: Any = None, cognito_client: Any = None) -> None:
    _tables.clear()
    _clients.clear()
    _tables.update(tables or {})
    for k, v in (("lambda", lambda_client), ("iot-data", iot_client), ("bedrock-runtime", bedrock_client),
                 ("cognito-idp", cognito_client)):
        if v is not None:
            _clients[k] = v


def table(name: str):
    if name not in _tables:
        import boto3
        _tables[name] = boto3.resource("dynamodb").Table(os.environ[TABLE_ENV[name]])
    return _tables[name]


def client(name: str):
    if name not in _clients:
        import boto3
        if name == "iot-data":
            # Use this account's ATS data endpoint (the legacy default endpoint is not valid for new accounts).
            endpoint = boto3.client("iot").describe_endpoint(endpointType="iot:Data-ATS")["endpointAddress"]
            _clients[name] = boto3.client("iot-data", endpoint_url=f"https://{endpoint}")
        else:
            _clients[name] = boto3.client(name)
    return _clients[name]


def to_ddb(item: dict[str, Any]) -> dict[str, Any]:
    """DynamoDB rejects float; convert (recursively) to Decimal."""
    def conv(v):
        if isinstance(v, float):
            return Decimal(str(v))
        if isinstance(v, dict):
            return {k: conv(x) for k, x in v.items()}
        if isinstance(v, list):
            return [conv(x) for x in v]
        return v
    return conv(item)


def from_ddb(v: Any) -> Any:
    """Decimal → int/float so results are JSON-serialisable."""
    if isinstance(v, Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    if isinstance(v, dict):
        return {k: from_ddb(x) for k, x in v.items()}
    if isinstance(v, list):
        return [from_ddb(x) for x in v]
    return v


def is_conditional_failure(exc: Exception) -> bool:
    return getattr(exc, "response", {}).get("Error", {}).get("Code") == "ConditionalCheckFailedException"


def invoke_async(function_env: str, payload: dict[str, Any]) -> bool:
    """Fire-and-forget Lambda invoke (e.g. ask the scheduler to replan). Never raises."""
    fn = os.environ.get(function_env)
    if not fn:
        log.info("%s not set; skipping async invoke %s", function_env, payload)
        return False
    try:
        client("lambda").invoke(FunctionName=fn, InvocationType="Event", Payload=json.dumps(payload).encode())
        return True
    except Exception:  # noqa: BLE001 — a failed replan trigger must not fail ingest/API; the 5-min tick catches up
        log.exception("async invoke of %s failed", fn)
        return False


def publish(topic: str, payload: dict[str, Any], qos: int = 1) -> None:
    client("iot-data").publish(topic=topic, qos=qos, payload=json.dumps(payload).encode())


def latest_item(table_name: str, pk_name: str, pk_value: str) -> dict[str, Any] | None:
    resp = table(table_name).query(
        KeyConditionExpression=f"{pk_name} = :p", ExpressionAttributeValues={":p": pk_value},
        ScanIndexForward=False, Limit=1,
    )
    items = resp.get("Items", [])
    return items[0] if items else None


def scan_all(table_name: str, **kwargs: Any) -> list[dict[str, Any]]:
    items, start = [], None
    while True:
        if start:
            kwargs["ExclusiveStartKey"] = start
        resp = table(table_name).scan(**kwargs)
        items.extend(resp.get("Items", []))
        start = resp.get("LastEvaluatedKey")
        if not start:
            return items
