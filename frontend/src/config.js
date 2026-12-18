const env = import.meta.env

export const config = {
  apiBaseUrl: (env.VITE_API_BASE_URL || '').replace(/\/$/, ''),
  userPoolId: env.VITE_COGNITO_USER_POOL_ID || '',
  clientId: env.VITE_COGNITO_CLIENT_ID || '',
  budgetKw: 68,
  ceilingKw: 72,
}

// Public demo ("Try the demo" on the landing page): a visitor explores the app with sample data, no account needed.
// Chosen with ?demo=admin | ?demo=resident, kept for the browser tab (sessionStorage); ?demo=off or "Exit demo" ends it.
// It never touches AWS: every request goes to the in-browser mock, and a banner says so on every screen.
const DEMO_KEY = 'gg-demo'
function readDemoRole() {
  if (typeof window === 'undefined') return null
  try {
    const q = new URLSearchParams(window.location.search).get('demo')
    if (q === 'admin' || q === 'resident') { window.sessionStorage.setItem(DEMO_KEY, q); return q }
    if (q === 'off') { window.sessionStorage.removeItem(DEMO_KEY); return null }
    const kept = window.sessionStorage.getItem(DEMO_KEY)
    return kept === 'admin' || kept === 'resident' ? kept : null
  } catch {
    return null
  }
}
export const DEMO_ROLE = readDemoRole()
export const PUBLIC_DEMO = DEMO_ROLE !== null
export function exitDemo() {
  try { window.sessionStorage.removeItem(DEMO_KEY) } catch { /* storage blocked: the reload below still clears the URL */ }
  window.location.assign('/')
}

// Mock mode: explicit opt-in, the public demo, or automatically when AWS isn't configured yet.
// The UI shows a permanent banner in this mode so it is never mistaken for live AWS data.
export const MOCK = env.VITE_USE_MOCK === 'true' || PUBLIC_DEMO || !config.apiBaseUrl || !config.userPoolId || !config.clientId

// Pilot enquiries (landing page "Talk to us about a pilot"). Placeholder until the team sets a real inbox.
// Public contact for buildings that want a pilot (given by Manas, Dec 18; shown on the landing page).
export const PILOT_EMAIL = import.meta.env.VITE_PILOT_EMAIL || 'manasmishra2518@gmail.com'
