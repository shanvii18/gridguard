// Friendly error and "page not found" screens.
import { Component } from 'react'

export function NotFound() {
  return (
    <main className="errpage">
      <p className="eyebrow">404</p>
      <h1>This page doesn't exist.</h1>
      <p className="muted">The link may be old or mistyped. Everything in GridGuard lives on the home page.</p>
      <a className="btn primary" href="/">Go to GridGuard</a>
    </main>
  )
}

export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false } }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(err) { console.error('GridGuard screen error', err) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="errpage">
        <p className="eyebrow">Something went wrong</p>
        <h1>This screen hit a problem.</h1>
        <p className="muted">Your geysers are not affected: they keep following their saved plans. Reload to try again.</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>Reload</button>
      </main>
    )
  }
}
