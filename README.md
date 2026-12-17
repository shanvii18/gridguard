# GridGuard

**Hot water on time. A building that stays within its power budget.**

Winter Hacks of AWS 2026 · Team Alpha (Shanvi Verma, Manas Mishra)

GridGuard coordinates pre-heating of storage geysers across a 50-flat residential building so that every resident gets hot water by their ready-by time and the building stays within a 68 kW planning budget (72 kW ceiling). Residents say *when* they need hot water. GridGuard decides *when* to energize each geyser.

**Status:** in progress (Dec 17–20, 2026). Simulated building and virtual devices, no mains hardware.

## Architecture (AWS)
- **Ingest:** Python simulator (50 virtual devices) → AWS IoT Core (MQTT) → Lambda (fault evaluation) → DynamoDB (telemetry + TTL)
- **Plan:** EventBridge / API → Scheduler Lambda → DynamoDB (plans + requests) → IoT Core commands
- **View:** React + Amplify → API Gateway (Cognito) → API Lambda → Amazon Bedrock (grounded report)

Infrastructure as code: AWS SAM ([infra/template.yaml](infra/template.yaml)).

## Develop
```bash
python -m venv .venv && .venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest -q
```
Copy `.env.example` → `.env` for local config. Never commit `.env`.

## License
MIT
