"""Cognito Post Confirmation trigger (Decision D5, revised Dec 17): a new resident gets access at once.

After the email code is confirmed, the flat the resident chose at sign-up (custom:requested_flat) becomes
their custom:flat_id and they join the "resident" group. No admin approval step. Residents still only see
their own flat (API privacy rule), and nobody can become admin by signing up.

If the requested flat is invalid, or Cognito refuses, the sign-up still succeeds (a trigger error would
block it) and the user lands on "waiting for approval"; an admin can then approve from the Residents panel.
"""
from __future__ import annotations

import logging
from typing import Any

from gridguard_shared import aws
from gridguard_shared.contract import FLAT_ID_RE

log = logging.getLogger()
log.setLevel(logging.INFO)


def normalise_flat(raw: str | None) -> str | None:
    """'F07', 'f7', '7' → 'F07'; anything outside F01–F50 → None."""
    s = (raw or "").strip().upper().removeprefix("F")
    if not s.isdigit():
        return None
    flat = f"F{int(s):02d}"
    return flat if FLAT_ID_RE.match(flat) else None


def handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    if event.get("triggerSource") != "PostConfirmation_ConfirmSignUp":
        return event   # e.g. forgot-password confirmation: nothing to do
    pool, user = event["userPoolId"], event["userName"]
    attrs = (event.get("request") or {}).get("userAttributes") or {}
    flat = normalise_flat(attrs.get("custom:requested_flat"))
    if not flat:
        log.warning("GRIDGUARD_ONBOARD no valid requested flat for %s; left for admin approval", user)
        return event
    try:
        cog = aws.client("cognito-idp")
        cog.admin_update_user_attributes(UserPoolId=pool, Username=user,
                                         UserAttributes=[{"Name": "custom:flat_id", "Value": flat}])
        cog.admin_add_user_to_group(UserPoolId=pool, Username=user, GroupName="resident")
        log.info("GRIDGUARD_ONBOARD %s -> resident of %s", user, flat)
    except Exception:  # never block the sign-up; the admin can still approve by hand
        log.exception("GRIDGUARD_ONBOARD auto-approve failed for %s", user)
    return event
