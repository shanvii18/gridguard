import { Amplify } from 'aws-amplify'
import { confirmSignIn, fetchAuthSession, signIn, signOut } from 'aws-amplify/auth'
import { config, MOCK } from './config'

if (!MOCK) {
  Amplify.configure({ Auth: { Cognito: { userPoolId: config.userPoolId, userPoolClientId: config.clientId } } })
}

let mockSession = null

function sessionFromIdToken(idToken) {
  const p = idToken.payload
  const groups = p['cognito:groups'] || []
  const role = groups.includes('admin') ? 'admin' : groups.includes('resident') ? 'resident' : null
  return { token: idToken.toString(), role, flatId: p['custom:flat_id'] || null, username: p['cognito:username'] }
}

/** Returns the current session or null. */
export async function currentSession() {
  if (MOCK) {
    // Mock-only shortcut for screenshots: ?as=admin or ?as=resident. Ignored when connected to AWS.
    const as = new URLSearchParams(window.location.search).get('as')
    if (!mockSession && (as === 'admin' || as === 'resident')) await login(as === 'admin' ? 'admin' : 'resident', '')
    return mockSession
  }
  try {
    const { tokens } = await fetchAuthSession()
    return tokens?.idToken ? sessionFromIdToken(tokens.idToken) : null
  } catch {
    return null
  }
}

/**
 * Sign in. Returns { session } or { needsNewPassword: true } for admin-created users on first login.
 */
export async function login(username, password, newPassword) {
  if (MOCK) {
    const admin = username.toLowerCase().startsWith('admin')
    mockSession = { token: 'mock', role: admin ? 'admin' : 'resident', flatId: admin ? null : 'F07', username }
    return { session: mockSession }
  }
  if (newPassword) {
    await confirmSignIn({ challengeResponse: newPassword })
  } else {
    const res = await signIn({ username, password })
    if (res.nextStep?.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') return { needsNewPassword: true }
    if (!res.isSignedIn) throw new Error(`Unsupported sign-in step: ${res.nextStep?.signInStep}`)
  }
  return { session: await currentSession() }
}

export async function logout() {
  if (MOCK) {
    mockSession = null
    return
  }
  await signOut()
}
