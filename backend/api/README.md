# backend/api/ (owner: Shanvi)

API Lambda behind API Gateway (HTTP API + Cognito JWT, throttled):
`POST /requests`, `GET /my-plan`, `GET /metrics` (admin: alerts, twin, load trace, `?report=1` Bedrock report), `POST /demo` (admin).

- `api_handler.py`: routes, auth, validation
- `metrics_view.py`: benchmark summary + load trace (pure functions)
- `report.py`: Amazon Bedrock report with unit-aware number validation + deterministic template fallback
