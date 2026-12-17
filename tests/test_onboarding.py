"""Post Confirmation trigger: a confirmed sign-up becomes a resident of the flat they chose (D5, revised)."""
import pytest

import post_confirmation as pc
from fakes import FakeCognito
from gridguard_shared import aws


def ev(flat, source="PostConfirmation_ConfirmSignUp", user="u-new"):
    return {"triggerSource": source, "userPoolId": "us-east-1_test", "userName": user,
            "request": {"userAttributes": {"email": "a@example.com", "custom:requested_flat": flat}}}


@pytest.fixture
def cog():
    c = FakeCognito({"u-new": {"attrs": {"email": "a@example.com"}, "groups": set()}})
    aws.use_fakes(cognito_client=c)
    return c


@pytest.mark.parametrize("raw,flat", [("F07", "F07"), ("f7", "F07"), ("7", "F07"), (" F50 ", "F50"), ("F01", "F01")])
def test_auto_approves_into_requested_flat(cog, raw, flat):
    out = pc.handler(ev(raw))
    assert out["userName"] == "u-new"                      # Cognito needs the event returned
    assert cog.users["u-new"]["attrs"]["custom:flat_id"] == flat
    assert cog.users["u-new"]["groups"] == {"resident"}    # never admin


@pytest.mark.parametrize("raw", ["F00", "F51", "F99", "abc", "", None])
def test_invalid_flat_is_left_for_admin(cog, raw):
    pc.handler(ev(raw))
    assert "custom:flat_id" not in cog.users["u-new"]["attrs"]
    assert cog.users["u-new"]["groups"] == set()


def test_other_triggers_do_nothing(cog):
    pc.handler(ev("F07", source="PostConfirmation_ConfirmForgotPassword"))
    assert cog.users["u-new"]["groups"] == set()


def test_cognito_failure_never_blocks_sign_up(cog):
    out = pc.handler(ev("F07", user="u-missing"))         # fake raises UserNotFound
    assert out["userName"] == "u-missing"
