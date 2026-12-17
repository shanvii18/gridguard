"""Resident onboarding (Decision D5): self sign-up → email verified → admin approves and assigns the flat.

Cognito stores and hashes passwords; nobody (developers included) can read them. Admins see account
details (name, email, requested flat, status, dates) and can approve, reject or reset.

  GET  /residents                                   admin → {pending:[...], residents:[...]}
  POST /residents {username, action: approve, flat_id}  → sets custom:flat_id + adds to group "resident"
  POST /residents {username, action: reject}            → deletes the unapproved sign-up
  POST /residents {username, action: reset_password}    → Cognito emails the user a reset code
"""
from __future__ import annotations

import os
from typing import Any

from gridguard_shared import aws
from gridguard_shared.contract import FLAT_ID_RE

ACTIONS = {"approve", "reject", "reset_password"}


def _pool() -> str:
    return os.environ["USER_POOL_ID"]


def _attrs(user: dict[str, Any]) -> dict[str, str]:
    return {a["Name"]: a["Value"] for a in user.get("Attributes") or user.get("UserAttributes") or []}


def _view(user: dict[str, Any], groups: set[str]) -> dict[str, Any]:
    a = _attrs(user)
    return {
        "username": user["Username"],
        "name": a.get("name", ""),
        "email": a.get("email", ""),
        "email_verified": a.get("email_verified") == "true",
        "requested_flat": a.get("custom:requested_flat", ""),
        "flat_id": a.get("custom:flat_id", ""),
        "status": user.get("UserStatus", ""),
        "enabled": user.get("Enabled", True),
        "created_at": str(user.get("UserCreateDate", "")),
        "role": "admin" if "admin" in groups else "resident" if "resident" in groups else "pending",
    }


def _group_members(cog, group: str) -> set[str]:
    names, token = set(), None
    while True:
        kw = {"UserPoolId": _pool(), "GroupName": group, "Limit": 60}
        if token:
            kw["NextToken"] = token
        page = cog.list_users_in_group(**kw)
        names |= {u["Username"] for u in page.get("Users", [])}
        token = page.get("NextToken")
        if not token:
            return names


def list_residents() -> dict[str, Any]:
    cog = aws.client("cognito-idp")
    admins, residents = _group_members(cog, "admin"), _group_members(cog, "resident")
    users, token = [], None
    while True:
        kw = {"UserPoolId": _pool(), "Limit": 60}
        if token:
            kw["PaginationToken"] = token
        page = cog.list_users(**kw)
        users += page.get("Users", [])
        token = page.get("PaginationToken")
        if not token:
            break
    out = [_view(u, {g for g, s in (("admin", admins), ("resident", residents)) if u["Username"] in s}) for u in users]
    pending = sorted((u for u in out if u["role"] == "pending"), key=lambda u: u["created_at"])
    approved = sorted((u for u in out if u["role"] == "resident"), key=lambda u: (u["flat_id"], u["name"]))
    return {"pending": pending, "residents": approved}


def act(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    """Returns (status, body). Raises ValueError for a bad request."""
    username, action = body.get("username"), body.get("action")
    if not isinstance(username, str) or not username or len(username) > 128:
        raise ValueError("username is required")
    if action not in ACTIONS:
        raise ValueError(f"action must be one of {sorted(ACTIONS)}")
    cog, pool = aws.client("cognito-idp"), _pool()
    if action == "approve":
        flat = body.get("flat_id")
        if not isinstance(flat, str) or not FLAT_ID_RE.match(flat):
            raise ValueError("approve needs flat_id F01..F50")
        cog.admin_update_user_attributes(UserPoolId=pool, Username=username,
                                         UserAttributes=[{"Name": "custom:flat_id", "Value": flat}])
        cog.admin_add_user_to_group(UserPoolId=pool, Username=username, GroupName="resident")
        return 200, {"approved": username, "flat_id": flat}
    if action == "reject":
        user = cog.admin_get_user(UserPoolId=pool, Username=username)
        groups = {g["GroupName"] for g in cog.admin_list_groups_for_user(UserPoolId=pool, Username=username).get("Groups", [])}
        if groups:
            raise ValueError("only pending sign-ups can be rejected")
        cog.admin_delete_user(UserPoolId=pool, Username=user["Username"])
        return 200, {"rejected": username}
    cog.admin_reset_user_password(UserPoolId=pool, Username=username)
    return 202, {"reset_sent": username}
