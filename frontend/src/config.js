const env = import.meta.env

export const config = {
  apiBaseUrl: (env.VITE_API_BASE_URL || '').replace(/\/$/, ''),
  userPoolId: env.VITE_COGNITO_USER_POOL_ID || '',
  clientId: env.VITE_COGNITO_CLIENT_ID || '',
  budgetKw: 68,
  ceilingKw: 72,
}

// Mock mode: explicit opt-in, or automatically when AWS isn't configured yet.
// The UI shows a permanent "DEMO DATA" banner in this mode so it is never mistaken for live AWS data.
export const MOCK = env.VITE_USE_MOCK === 'true' || !config.apiBaseUrl || !config.userPoolId || !config.clientId

// Pilot enquiries (landing page "Talk to us about a pilot"). Placeholder until the team sets a real inbox.
export const PILOT_EMAIL = import.meta.env.VITE_PILOT_EMAIL || 'pilot@gridguard.example'
