# backend/scheduler/ (wiring: Shanvi · core algorithm: Manas)

`scheduler_handler.py` loads state, calls `gridguard_shared.scheduler.plan_building` (Manas), then versions, stores and publishes plans to `gridguard/cmd/{flat_id}`.
Triggers: EventBridge every 5 min, new requests, building-load jumps, admin replan.
