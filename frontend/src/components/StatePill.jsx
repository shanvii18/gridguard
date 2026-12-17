// Device state → icon + label (colour is never the only cue).
const STATES = {
  heating: { cls: 'good', icon: '🔥', label: 'Heating' },
  queued: { cls: 'neutral', icon: '⏳', label: 'Scheduled' },
  paused: { cls: 'warning', icon: '⏸', label: 'Paused for building load' },
  idle: { cls: 'neutral', icon: '○', label: 'Idle' },
  override: { cls: 'warning', icon: '⚡', label: 'Manual override' },
  no_data: { cls: 'neutral', icon: '?', label: 'No recent data' },
}

export default function StatePill({ state }) {
  const s = STATES[state] || STATES.no_data
  return <span className={`pill ${s.cls}`}><span aria-hidden="true">{s.icon}</span>{s.label}</span>
}
