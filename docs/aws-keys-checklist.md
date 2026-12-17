# When the AWS keys arrive: Shanvi's Day-1 checklist

Goal (Day-1 exit gate): **telemetry stored in DynamoDB + baseline graph.**

## 0. One-time tooling (can do now, no keys needed)
- [ ] Install AWS CLI v2: `winget install Amazon.AWSCLI`
- [ ] Install AWS SAM CLI: `winget install Amazon.SAM-CLI`
- [ ] Restart the terminal → `aws --version` and `sam --version`
- [ ] Python env: `python -m venv .venv` → `.venv/Scripts/python -m pip install -r requirements-dev.txt`
- [ ] Full tool list for both members: CLAUDE.md → "Setup & requirements"

## 1. Manas (account owner) does
- [ ] In IAM → user `gridguard-dev` → add inline policy from `infra/policies/gridguard-dev-deployer.json` (replace `ACCOUNT_ID` with the 12-digit account ID)
- [ ] Bedrock console (us-east-1) → enable access to the chosen model (needed Day 3)
- [ ] Share the access key privately (not in Git, not in a group chat)

## 2. Credentials (local only)
- [ ] Paste the keys into `.env` (gitignored), **and** run `aws configure --profile gridguard` (region `us-east-1`)
- [ ] Check: `aws sts get-caller-identity --profile gridguard` shows `user/gridguard-dev`
- [ ] Check: `git status` does **not** list `.env`

## 3. Deploy the Day-1 stack
```bash
cd infra
sam validate --lint
sam build
sam deploy --guided --profile gridguard --stack-name gridguard-dev --region us-east-1 \
  --capabilities CAPABILITY_IAM --parameter-overrides Stage=dev BudgetEmail=<your email>
```
- [ ] Answer "save to samconfig.toml" → **Y** (has no secrets; OK to commit)
- [ ] Confirm the budget-alert subscription email

## 4. Simulator certificate (IoT Core)
```bash
mkdir -p certs
aws iot create-keys-and-certificate --set-as-active --profile gridguard \
  --certificate-pem-outfile certs/sim.cert.pem --private-key-outfile certs/sim.private.key \
  --query certificateArn --output text          # copy the ARN
aws iot attach-policy --policy-name gridguard-dev-simulator --target <CERT_ARN> --profile gridguard
aws iot attach-thing-principal --thing-name gridguard-dev-simulator --principal <CERT_ARN> --profile gridguard
curl -o certs/AmazonRootCA1.pem https://www.amazontrust.com/repository/AmazonRootCA1.pem
aws iot describe-endpoint --endpoint-type iot:Data-ATS --profile gridguard   # → IOT_ENDPOINT in .env
```
- [ ] `certs/` is gitignored. Verify with `git status`
- [ ] Share the cert files with Manas privately if he runs the simulator

## 5. Smoke test (end-to-end ingest)
- [ ] Register one device: `aws dynamodb put-item --table-name gridguard-dev-devices --item '{"flat_id":{"S":"F01"},"tank_l":{"N":"15"},"rated_kw":{"N":"2"},"mode":{"S":"managed"},"plan_version":{"N":"0"}}' --profile gridguard`
- [ ] IoT console → MQTT test client → publish to `gridguard/telemetry/F01`:
  `{"timestamp":"2026-12-17T02:30:00Z","flat_id":"F01","kw":2.0,"state":"heating","energy_kwh":0.5,"source":"simulator"}`
- [ ] Item appears in `gridguard-dev-telemetry`
- [ ] Publish a normal cycle end `"energy_kwh":0.94` → **no** alert (normal 15 L cycle)
- [ ] Publish `"energy_kwh":1.3` (stuck thermostat, threshold ≈ 1.22 kWh) → item `flat_id=F01, alert_key=OPEN, status=open` in `gridguard-dev-alerts` + `GRIDGUARD_ALERT opened` in CloudWatch `/aws/lambda/gridguard-dev-ingest`
- [ ] Publish `"energy_kwh":1.5` again → still **one** OPEN item (last_seen updated, no duplicate)
- [ ] Publish `"state":"idle","kw":0,"energy_kwh":1.5` → OPEN item gone, history item `status=resolved` present
- [ ] Malformed payload → "rejected telemetry" log line, no item written
- [ ] Log result in the CLAUDE.md Handoff Log
