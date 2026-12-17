# frontend/ (owner: Shanvi)

React + Vite resident/admin UI, hosted on AWS Amplify, signing in with Amazon Cognito.

```bash
cd frontend
npm ci          # first time / after pulling
npm run dev     # http://localhost:5173
npm run build   # production build → dist/
```

- **Config** comes from the repo-root `.env` (`VITE_API_BASE_URL`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`, which are the `sam deploy` outputs).
- **Mock mode:** without those values (or with `VITE_USE_MOCK=true`) the app uses `src/mock.js` and shows a yellow **DEMO DATA** banner. Never record the demo video in mock mode. In mock mode, `?as=admin`, `?as=resident` or `?as=pending` skips the login form, and `?auth=signup|signin|verify|forgot` opens a sign-in step. Demo logins: `admin@gridguard.demo` / `Admin12345`, `asha@gridguard.demo` / `Resident123`, verification code `123456`.
- **Times:** the API is UTC, and the UI shows IST (`src/time.js`).
- **Charts:** colours are the dataviz reference palette slots 1–3, validated on both surfaces (see `src/styles.css`). Every chart has a legend and a table view, and state is never shown by colour alone.

| Screen | Playbook items |
|---|---|
| Resident: plan, ready-by, heating window, ETA if infeasible, request form with recurring presets | #01, #02, #07, #09 |
| Admin: load chart vs 68/72 kW, 50-flat twin, fault alerts, comparison, Bedrock summary, demo controls | #03–#06, #08, #10–#12 |

## Design ("Thermal control room")
Dark ink surfaces. Warm amber = energy going into water; cold blue = idle capacity. The admin hero is the building itself: 10 floors × 5 windows (one per flat's geyser) with the load rising behind the facade and the 68 kW budget as the glowing ceiling line. Fonts: Instrument Serif, Geist, Geist Mono (Google Fonts, SIL Open Font License). Chart colours were checked with a colour-blind-safety validator on the dark surface; every chart has a legend and a table view.
