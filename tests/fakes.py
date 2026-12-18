"""In-memory fakes for DynamoDB tables and AWS clients (just the subset our Lambdas use)."""
from __future__ import annotations

import json
import re
from decimal import Decimal


class ConditionalFail(Exception):
    response = {"Error": {"Code": "ConditionalCheckFailedException"}}


class FakeTable:
    def __init__(self, pk="flat_id", sk=None, items=()):
        self.pk, self.sk, self.items = pk, sk, {}
        self.puts: list[dict] = []
        for i in items:
            self.items[self._key(i)] = dict(i)

    def _key(self, d):
        return (d[self.pk], d.get(self.sk) if self.sk else None)

    def _check(self, existing, cond, values):
        if not cond:
            return
        if cond.startswith("attribute_not_exists"):
            if existing is not None:
                raise ConditionalFail()
            return
        m = re.match(r"(\w+) = (:\w+)", cond)
        if m and (existing is None or existing.get(m.group(1)) != values[m.group(2)]):
            raise ConditionalFail()

    def put_item(self, Item, ConditionExpression=None, ExpressionAttributeValues=None):
        assert not any(isinstance(v, float) for v in Item.values()), "floats must be Decimal"
        self._check(self.items.get(self._key(Item)), ConditionExpression, ExpressionAttributeValues or {})
        self.items[self._key(Item)] = dict(Item)
        self.puts.append(Item)

    def get_item(self, Key):
        item = self.items.get(self._key(Key))
        return {"Item": dict(item)} if item else {}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues=None, ConditionExpression=None,
                    ExpressionAttributeNames=None):
        values = ExpressionAttributeValues or {}
        existing = self.items.get(self._key(Key))
        self._check(existing, ConditionExpression, values)
        item = existing if existing is not None else dict(Key)
        names = ExpressionAttributeNames or {}
        if UpdateExpression.startswith("REMOVE "):
            for attr in UpdateExpression[len("REMOVE "):].split(","):
                item.pop(names.get(attr.strip(), attr.strip()), None)
        for attr, ph in re.findall(r"(#?\w+) = (:\w+)", UpdateExpression.replace("SET ", "")):
            item[names.get(attr, attr)] = values[ph]
        self.items[self._key(Key)] = item

    def delete_item(self, Key, ReturnValues=None):
        old = self.items.pop(self._key(Key), None)
        return {"Attributes": old} if old else {}

    def query(self, KeyConditionExpression, ExpressionAttributeValues, ScanIndexForward=True, Limit=None,
              ProjectionExpression=None, ExpressionAttributeNames=None):
        pk_val = ExpressionAttributeValues[re.match(r"\w+ = (:\w+)", KeyConditionExpression).group(1)]
        rows = [dict(v) for (pk, _), v in self.items.items() if pk == pk_val]
        m = re.search(r"AND (#?\w+) >= (:\w+)", KeyConditionExpression)
        if m:
            attr = (ExpressionAttributeNames or {}).get(m.group(1), m.group(1))
            rows = [r for r in rows if r[attr] >= ExpressionAttributeValues[m.group(2)]]
        if self.sk:
            rows.sort(key=lambda r: r[self.sk], reverse=not ScanIndexForward)
        if Limit:
            rows = rows[:Limit]
        return {"Items": rows}

    def scan(self, **kwargs):
        return {"Items": [dict(v) for v in self.items.values()]}


class FakeLambda:
    def __init__(self):
        self.invocations: list[dict] = []

    def invoke(self, FunctionName, InvocationType, Payload):
        self.invocations.append({"fn": FunctionName, "type": InvocationType, "payload": json.loads(Payload)})


class FakeIot:
    def __init__(self):
        self.published: list[dict] = []

    def publish(self, topic, qos, payload):
        self.published.append({"topic": topic, "qos": qos, "payload": json.loads(payload)})


class FakeBedrock:
    def __init__(self, text=None, error=None):
        self.text, self.error, self.calls = text, error, 0

    def converse(self, **kwargs):
        self.calls += 1
        if self.error:
            raise self.error
        return {"output": {"message": {"content": [{"text": self.text}]}}}


def device(flat_id, tank_l=15, rated_kw=2, mode="managed", plan_version=0):
    return {"flat_id": flat_id, "tank_l": Decimal(str(tank_l)), "rated_kw": Decimal(str(rated_kw)),
            "mode": mode, "plan_version": Decimal(plan_version)}


def all_tables(devices=()):
    return {
        "devices": FakeTable(items=devices),
        "telemetry": FakeTable(sk="timestamp"),
        "requests": FakeTable(sk="request_id"),
        "plans": FakeTable(sk="plan_key"),
        "metrics": FakeTable(pk="scenario_id", sk="mode"),
        "alerts": FakeTable(sk="alert_key"),
    }


class FakeCognito:
    """Minimal cognito-idp admin API: users {username: {"attrs": {...}, "groups": set()}}."""

    class UserNotFound(Exception):
        response = {"Error": {"Code": "UserNotFoundException"}}

    def __init__(self, users=None):
        self.users = users or {}
        self.reset = []

    def _u(self, Username):
        if Username not in self.users:
            raise self.UserNotFound(Username)
        return self.users[Username]

    def _out(self, name, u):
        return {"Username": name, "UserStatus": u.get("status", "CONFIRMED"), "Enabled": True,
                "UserCreateDate": u.get("created", "2026-12-17T10:00:00Z"),
                "Attributes": [{"Name": k, "Value": v} for k, v in u["attrs"].items()]}

    def list_users(self, UserPoolId, Limit, PaginationToken=None):
        return {"Users": [self._out(n, u) for n, u in self.users.items()]}

    def list_users_in_group(self, UserPoolId, GroupName, Limit, NextToken=None):
        return {"Users": [self._out(n, u) for n, u in self.users.items() if GroupName in u["groups"]]}

    def admin_get_user(self, UserPoolId, Username):
        return self._out(Username, self._u(Username))

    def admin_list_groups_for_user(self, UserPoolId, Username):
        return {"Groups": [{"GroupName": g} for g in self._u(Username)["groups"]]}

    def admin_update_user_attributes(self, UserPoolId, Username, UserAttributes):
        self._u(Username)["attrs"].update({a["Name"]: a["Value"] for a in UserAttributes})

    def admin_add_user_to_group(self, UserPoolId, Username, GroupName):
        self._u(Username)["groups"].add(GroupName)

    def admin_delete_user(self, UserPoolId, Username):
        self._u(Username)
        del self.users[Username]

    def admin_reset_user_password(self, UserPoolId, Username):
        self._u(Username)
        self.reset.append(Username)
