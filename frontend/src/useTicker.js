import { useEffect, useRef, useState } from 'react'

/** Animates a number from its PREVIOUS value to the new one (never from 0 or a made-up start). */
export function useTicker(value, ms = 600) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    if (value == null || from.current == null || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      from.current = value; setShown(value); return undefined
    }
    const a = from.current, t0 = performance.now()
    let id
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3
      setShown(a + (value - a) * e)
      if (k < 1) id = requestAnimationFrame(tick); else from.current = value
    }
    id = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(id); from.current = value }
  }, [value, ms])
  return shown
}
