// Device state → icon + label (colour is never the only cue).
const STATES = {
  heating: { cls: 'heat', icon: '🔥', label: 'Heating' },
  queued: { cls: '', icon: '⏳', label: 'Scheduled' },
  paused: { cls: 'cold', icon: '⏸', label: 'Paused for building load' },
  idle: { cls: '', icon: '○', label: 'Idle' },
  override: { cls: 'warning', icon: '⚡', label: 'Manual override' },
  opt_out: { cls: 'cold', icon: '⌁', label: 'Opted out' },
  no_data: { cls: '', icon: '?', label: 'No recent data' },
}

export default function StatePill({ state }) {
  const s = STATES[state] || STATES.no_data
  return <span className={`pill ${s.cls}`}><span aria-hidden="true">{s.icon}</span>{s.label}</span>
}
