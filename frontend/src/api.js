import { config, MOCK } from './config'
import { currentSession } from './auth'
import { mockApi } from './mock'

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function call(method, path, body) {
  if (MOCK) return mockApi(method, path, body, await currentSession())
  const session = await currentSession()
  if (!session) throw new ApiError(401, 'Please sign in again.')
  const res = await fetch(`${config.apiBaseUrl}${path}`, {
    method,
    headers: { Authorization: session.token, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`)
  return data
}

export const api = {
  myPlan: (flatId) => call('GET', `/my-plan${flatId ? `?flat_id=${flatId}` : ''}`),
  metrics: (withReport = false) => call('GET', `/metrics${withReport ? '?report=1' : ''}`),
  createRequest: (req) => call('POST', '/requests', req),
  removeRequest: (requestId, flatId) => call('POST', '/requests/remove', flatId ? { request_id: requestId, flat_id: flatId } : { request_id: requestId }),
  setMode: (mode, flatId) => call('POST', '/my-device', flatId ? { mode, flat_id: flatId } : { mode }),
  // P2 vacation mode (D9): ISO UTC time, or null to end it
  setAway: (awayUntil, flatId) => call('POST', '/my-device', flatId ? { away_until: awayUntil, flat_id: flatId } : { away_until: awayUntil }),
  demo: (action, flatId) => call('POST', '/demo', flatId ? { action, flat_id: flatId } : { action }),
  residents: () => call('GET', '/residents'),
  residentAction: (username, action, flatId) => call('POST', '/residents', flatId ? { username, action, flat_id: flatId } : { username, action }),
}
