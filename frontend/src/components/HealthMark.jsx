// Geyser health at a glance: a shield with a tick when every geyser is healthy, a pulsing warning otherwise.
export default function HealthMark({ alerts = 0, size = 44 }) {
  const ok = alerts === 0
  return (
    <span className={`hmark ${ok ? 'ok' : 'bad'}`} style={{ width: size, height: size }} role="img"
      aria-label={ok ? 'All geysers healthy' : `${alerts} geyser fault alert${alerts > 1 ? 's' : ''}`}>
      <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path className="hm-shield" d="M12 2.5l8 3v6.2c0 5-3.4 8.3-8 9.8-4.6-1.5-8-4.8-8-9.8V5.5l8-3z" />
        {ok ? <path className="hm-sign" d="M8.3 12.2l2.6 2.6 4.9-5.2" /> : <><path className="hm-sign" d="M12 7.6v5.2" /><path className="hm-sign" d="M12 16.2h.01" /></>}
      </svg>
    </span>
  )
}
