# When the AWS account works: deployment checklist

One `sam deploy` creates **everything**: IoT Core rules, 3 Lambdas, 6 DynamoDB tables, EventBridge tick,
Cognito, API Gateway and the budget alert. Sections 1–5 = ingest (Day-1 gate: telemetry stored + baseline graph).
Sections 6–9 = API, login, Bedrock and Amplify (Day-3 gate: live URL + repeatable demo).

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
- [ ] **Console access for Shanvi** (the demo video must show the AWS console): IAM → `gridguard-dev` → Security credentials → **Enable console access** with a password, and attach the AWS-managed **ReadOnlyAccess** policy as well. Or create a separate IAM user `shanvi` with the same policies.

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
  --capabilities CAPABILITY_IAM --parameter-overrides Stage=dev BudgetEmail=<your email> BedrockModelId=<model id or leave empty>
```
- [ ] Answer "save to samconfig.toml" → **Y** (has no secrets; OK to commit)
- [ ] "ApiFunction has no authentication. Is this okay?" will **not** appear (the Cognito JWT authorizer is the default). If it does, stop and tell Claude.
- [ ] Copy the **Outputs** `ApiUrl`, `UserPoolId` and `UserPoolClientId` into `.env` as `VITE_API_BASE_URL`, `VITE_COGNITO_USER_POOL_ID` and `VITE_COGNITO_CLIENT_ID`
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
- [ ] Building load: publish to `gridguard/building`
  `{"timestamp":"2026-12-17T02:35:00Z","base_kw":30,"pump_kw":5,"other_kw":0,"source":"simulator"}` → stored under `flat_id=BUILDING`, and the scheduler log shows `reason=building_load_change`
- [ ] Log result in the CLAUDE.md Handoff Log

## 6. Register the fleet
- [ ] When Manas's simulator has `simulator/devices.json` (50 devices):
  `.venv/Scripts/python scripts/seed_devices.py simulator/devices.json --profile gridguard`

## 7. Login users (Cognito, email sign-in, Decision D5)
Residents create their own accounts in the app ("I'm new here") and confirm their email. The admin then approves them in
the admin dashboard → **Residents**. Only the **first admin** is created by CLI:
```bash
POOL=<UserPoolId>
ADMIN=<admin email you can read>
aws cognito-idp admin-create-user --user-pool-id $POOL --username $ADMIN --message-action SUPPRESS \
  --user-attributes Name=email,Value=$ADMIN Name=email_verified,Value=true Name=name,Value="Building admin" --profile gridguard
aws cognito-idp admin-set-user-password --user-pool-id $POOL --username $ADMIN --password '<Strong-Pass-123>' --permanent --profile gridguard
aws cognito-idp admin-add-user-to-group --user-pool-id $POOL --username $ADMIN --group-name admin --profile gridguard
```
- [ ] Passwords: 10+ characters with upper, lower, a number and a special character. Keep them out of Git and chat. Nobody can read a password back from Cognito (only reset it).
- [ ] Test the resident path: open the app → "I'm new here" → sign up with a second email you can read → enter the code → "Almost there" screen → as admin, approve with a flat → resident clicks **Check again** → resident dashboard.
- [ ] Cognito's built-in email sender allows about 50 emails a day. That is fine for the demo; don't load-test sign-ups.

## 8. Amazon Bedrock report
- [ ] Manas: Bedrock console (us-east-1) → **Model access** → enable one text model
- [ ] Pick its **inference profile ID** (Bedrock → Cross-region inference) or model ID, then redeploy with `BedrockModelId=<id>`
- [ ] Admin dashboard → **Generate summary** → pill shows "Amazon Bedrock · numbers verified". If it shows "Template (…)", the reason is printed there.

## 9. Amplify Hosting (live URL)
- [ ] Amplify console → **Create new app → GitHub** → repo `shanvii18/gridguard`, branch `main` (uses `amplify.yml`)
- [ ] Environment variables: `AMPLIFY_MONOREPO_APP_ROOT=frontend`, plus the three `VITE_*` values from section 3
- [ ] Deploy → open the `https://main.<id>.amplifyapp.com` URL → sign in as admin and as resident07
- [ ] Tighten CORS: redeploy SAM with `FrontendOrigin=https://main.<id>.amplifyapp.com`
- [ ] Confirm **no yellow DEMO DATA banner** on the live site
