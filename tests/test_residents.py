"""D5 resident onboarding: admin-only list / approve / reject / reset; passwords never exposed."""
import json

import pytest

import api_handler as api
from fakes import FakeCognito, all_tables
from gridguard_shared import aws
from test_api import ev


@pytest.fixture
def cog(monkeypatch):
    monkeypatch.setenv("USER_POOL_ID", "us-east-1_test")
    c = FakeCognito({
        "u-new": {"attrs": {"name": "Asha", "email": "asha@example.com", "email_verified": "true",
                            "custom:requested_flat": "F12"}, "groups": set()},
        "u-res": {"attrs": {"name": "Ravi", "email": "ravi@example.com", "custom:flat_id": "F07"},
                  "groups": {"resident"}},
        "u-adm": {"attrs": {"name": "Admin", "email": "admin@example.com"}, "groups": {"admin"}},
    })
    aws.use_fakes(tables=all_tables(), cognito_client=c)
    return c


def call(*a, **kw):
    r = api.handler(ev(*a, **kw))
    return r["statusCode"], json.loads(r["body"])


def test_admin_only(cog):
    assert call("GET /residents", "f01")[0] == 403
    assert call("POST /residents", "f01", body={"username": "u-new", "action": "approve", "flat_id": "F12"})[0] == 403
    assert call("GET /residents")[0] == 401


def test_list_splits_pending_and_never_returns_passwords(cog):
    s, b = call("GET /residents", "admin")
    assert s == 200
    assert [u["username"] for u in b["pending"]] == ["u-new"]
    assert b["pending"][0]["requested_flat"] == "F12" and b["pending"][0]["email_verified"]
    assert [u["flat_id"] for u in b["residents"]] == ["F07"]
    assert "password" not in json.dumps(b).lower()


def test_approve_assigns_flat_and_group(cog):
    s, b = call("POST /residents", "admin", body={"username": "u-new", "action": "approve", "flat_id": "F12"})
    assert s == 200 and b == {"approved": "u-new", "flat_id": "F12"}
    assert cog.users["u-new"]["attrs"]["custom:flat_id"] == "F12"
    assert "resident" in cog.users["u-new"]["groups"]


@pytest.mark.parametrize("body", [
    {"username": "u-new", "action": "approve"},
    {"username": "u-new", "action": "approve", "flat_id": "F99"},
    {"username": "u-new", "action": "promote"},
    {"action": "approve", "flat_id": "F01"},
])
def test_bad_requests(cog, body):
    assert call("POST /residents", "admin", body=body)[0] == 400


def test_reject_only_pending(cog):
    assert call("POST /residents", "admin", body={"username": "u-res", "action": "reject"})[0] == 400
    assert "u-res" in cog.users
    assert call("POST /residents", "admin", body={"username": "u-new", "action": "reject"})[0] == 200
    assert "u-new" not in cog.users


def test_reset_password_and_unknown_user(cog):
    assert call("POST /residents", "admin", body={"username": "u-res", "action": "reset_password"})[0] == 202
    assert cog.reset == ["u-res"]
    assert call("POST /residents", "admin", body={"username": "ghost", "action": "reset_password"})[0] == 404
