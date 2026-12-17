import { useCallback, useEffect, useRef, useState } from 'react'

/** Fetch now, then every `ms` while the tab is visible. Returns { data, error, loading, refresh }. */
export function usePoll(fetcher, ms) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const fetchRef = useRef(fetcher)
  fetchRef.current = fetcher

  const refresh = useCallback(async () => {
    try {
      setData(await fetchRef.current())
      setError('')
    } catch (e) {
      setError(e.message || 'Could not load data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const id = setInterval(() => document.visibilityState === 'visible' && refresh(), ms)
    return () => clearInterval(id)
  }, [refresh, ms])

  return { data, error, loading, refresh }
}
