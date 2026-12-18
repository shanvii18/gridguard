import { Amplify } from 'aws-amplify'
import {
  confirmResetPassword, confirmSignIn, confirmSignUp, fetchAuthSession, resendSignUpCode, resetPassword,
  signIn, signOut, signUp,
} from 'aws-amplify/auth'
import { config, DEMO_ROLE, MOCK } from './config'

if (!MOCK) {
  Amplify.configure({ Auth: { Cognito: { userPoolId: config.userPoolId, userPoolClientId: config.clientId, loginWith: { email: true } } } })
}

// ---- mock mode (no AWS yet): an in-memory user list so every screen can be exercised ----
let mockSession = null
const mockUsers = {
  'admin@gridguard.demo': { name: 'Building admin', role: 'admin', password: 'Admin12345' },
  'asha@gridguard.demo': { name: 'Asha', role: 'resident', flatId: 'F07', password: 'Resident123' },
}
const delay = (v) => new Promise((r) => setTimeout(() => r(v), 350))

function sessionFromIdToken(idToken) {
  const p = idToken.payload
  const groups = p['cognito:groups'] || []
  const role = groups.includes('admin') ? 'admin' : groups.includes('resident') ? 'resident' : null
  return {
    token: idToken.toString(), role, flatId: p['custom:flat_id'] || null, name: p.name || '', email: p.email || '',
    requestedFlat: p['custom:requested_flat'] || null,
  }
}

/** Current session or null. `refresh` re-reads groups (after an admin approves the account). */
export async function currentSession({ refresh = false } = {}) {
  if (MOCK) {
    // Mock-only shortcut for screenshots: ?as=admin | resident | pending. Ignored when connected to AWS.
    // The public demo ("Try the demo") enters the same way, as the building admin or as the resident of F07.
    const as = new URLSearchParams(window.location.search).get('as') || DEMO_ROLE
    if (!mockSession && as === 'admin') mockSession = { token: 'mock', role: 'admin', name: 'Building admin', email: 'admin@gridguard.demo' }
    if (!mockSession && as === 'resident') mockSession = { token: 'mock', role: 'resident', flatId: 'F07', name: 'Asha', email: 'asha@gridguard.demo' }
    if (!mockSession && as === 'pending') mockSession = { token: 'mock', role: null, name: 'Ravi', email: 'ravi@gridguard.demo', requestedFlat: 'F12' }
    return mockSession
  }
  try {
    const { tokens } = await fetchAuthSession({ forceRefresh: refresh })
    return tokens?.idToken ? sessionFromIdToken(tokens.idToken) : null
  } catch {
    return null
  }
}

/** Sign in with email + password. Returns { session } or { needsNewPassword } or { needsConfirm }. */
export async function login(email, password) {
  email = email.trim().toLowerCase()
  if (MOCK) {
    const u = mockUsers[email]
    if (!u || u.password !== password) {
      // Demo convenience: any email starting with "admin" opens the admin view, anything else resident F07.
      if (!u && password.length > 0) {
        const admin = email.startsWith('admin')
        mockSession = { token: 'mock', role: admin ? 'admin' : 'resident', flatId: admin ? null : 'F07', name: email.split('@')[0], email }
        return delay({ session: mockSession })
      }
      throw new Error('Incorrect email or password.')
    }
    if (u.unconfirmed) return delay({ needsConfirm: true })
    mockSession = { token: 'mock', role: u.role, flatId: u.flatId || null, name: u.name, email, requestedFlat: u.requestedFlat }
    return delay({ session: mockSession })
  }
  const res = await signIn({ username: email, password })
  const step = res.nextStep?.signInStep
  if (step === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') return { needsNewPassword: true }
  if (step === 'CONFIRM_SIGN_UP') return { needsConfirm: true }
  if (!res.isSignedIn) throw new Error(`Unsupported sign-in step: ${step}`)
  return { session: await currentSession() }
}

/** Admin-created accounts must choose a new password on first sign-in. */
export async function setFirstPassword(newPassword) {
  if (MOCK) return { session: mockSession }
  await confirmSignIn({ challengeResponse: newPassword })
  return { session: await currentSession() }
}

/** New resident: create the account. Cognito emails a 6-digit code. Password is hashed by Cognito, never stored by us. */
export async function register({ name, email, flat, password }) {
  email = email.trim().toLowerCase()
  if (MOCK) {
    if (mockUsers[email]) throw new Error('An account with this email already exists. Sign in instead.')
    mockUsers[email] = { name, role: null, requestedFlat: flat, password, unconfirmed: true }
    return delay({ email })
  }
  await signUp({
    username: email, password,
    options: { userAttributes: { email, name: name.trim(), 'custom:requested_flat': flat } },
  })
  return { email }
}

export async function confirmRegistration(email, code) {
  email = email.trim().toLowerCase()
  if (MOCK) {
    if (code !== '123456') throw new Error('That code is not right. In demo mode the code is 123456.')
    // Same as the Cognito Post Confirmation trigger: the chosen flat is assigned at once (D5, revised).
    Object.assign(mockUsers[email], { unconfirmed: false, role: 'resident', flatId: mockUsers[email].requestedFlat })
    return delay(true)
  }
  await confirmSignUp({ username: email, confirmationCode: code.trim() })
  return true
}

export async function resendCode(email) {
  if (MOCK) return delay(true)
  await resendSignUpCode({ username: email.trim().toLowerCase() })
  return true
}

export async function startPasswordReset(email) {
  if (MOCK) return delay(true)
  await resetPassword({ username: email.trim().toLowerCase() })
  return true
}

export async function finishPasswordReset(email, code, newPassword) {
  email = email.trim().toLowerCase()
  if (MOCK) {
    if (code !== '123456') throw new Error('That code is not right. In demo mode the code is 123456.')
    if (mockUsers[email]) mockUsers[email].password = newPassword
    return delay(true)
  }
  await confirmResetPassword({ username: email, confirmationCode: code.trim(), newPassword })
  return true
}

export async function logout() {
  if (MOCK) {
    mockSession = null
    return
  }
  await signOut()
}

/** Cognito password policy (infra/template.yaml): 6+ chars, upper, lower, number, special character. */
export function passwordProblems(pw) {
  const out = []
  if (pw.length < 6) out.push('6+ characters')
  if (!/[A-Z]/.test(pw)) out.push('an uppercase letter')
  if (!/[a-z]/.test(pw)) out.push('a lowercase letter')
  if (!/[0-9]/.test(pw)) out.push('a number')
  if (!/[^A-Za-z0-9]/.test(pw)) out.push('a special character')
  return out
}
