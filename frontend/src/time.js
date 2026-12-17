// Store UTC, display IST (playbook slide 10). IST = UTC+05:30, no daylight saving.
const IST_OFFSET_MIN = 330
const TZ = 'Asia/Kolkata'

const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })
const dateFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })

export const fmtTime = (iso) => (iso ? timeFmt.format(new Date(iso)) : '-')
export const fmtDate = (iso) => (iso ? dateFmt.format(new Date(iso)) : '-')
export const fmtDateTime = (iso) => (iso ? `${fmtDate(iso)}, ${fmtTime(iso)} IST` : '-')

export function toUtcIso(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/** IST calendar date (YYYY-MM-DD) + IST time (HH:MM) → UTC ISO "…Z". */
export function istToUtcIso(ymd, hhmm) {
  const [y, m, d] = ymd.split('-').map(Number)
  const [hh, mm] = hhmm.split(':').map(Number)
  return toUtcIso(new Date(Date.UTC(y, m - 1, d, hh, mm) - IST_OFFSET_MIN * 60000))
}

/** Today's IST date as YYYY-MM-DD, optionally shifted by whole days. */
export function istYmd(offsetDays = 0) {
  const ist = new Date(Date.now() + IST_OFFSET_MIN * 60000 + offsetDays * 86400000)
  return ist.toISOString().slice(0, 10)
}

/** Next occurrence of an IST clock time (today if still ≥5 min ahead, else tomorrow). */
export function nextIstOccurrence(hhmm) {
  const today = istToUtcIso(istYmd(0), hhmm)
  return new Date(today).getTime() > Date.now() + 5 * 60000 ? today : istToUtcIso(istYmd(1), hhmm)
}

export const minutesBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 60000)
