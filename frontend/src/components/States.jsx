// Shared loading / error states, so every page waits and fails the same way.

/** Grey placeholder blocks shaped like the page that is loading. */
export function Skeleton({ label = 'Loading…', rows = ['big', 'card', 'short'] }) {
  return (
    <div className="skel" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {rows.map((r, i) => <div key={i} className={`skel-line ${r}`} />)}
    </div>
  )
}

/** A friendly message box with an optional retry button. */
export function StateBox({ title, children, onRetry, retryLabel = 'Try again' }) {
  return (
    <div className="state-box" role="alert">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {onRetry && <button type="button" className="btn" onClick={onRetry}>{retryLabel}</button>}
    </div>
  )
}
