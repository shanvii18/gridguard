// Inline icons (drawn for GridGuard; stroke = currentColor).
const S = (p) => ({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...p })

export const Eye = (p) => <svg {...S(p)}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
export const EyeOff = (p) => <svg {...S(p)}><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><path d="M3 3l18 18" /></svg>
export const Key = (p) => <svg {...S(p)}><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3M15 8l2 2" /></svg>
export const DoorIn = (p) => <svg {...S(p)}><path d="M4 21V4a1 1 0 0 1 1-1h9l5 2v16" /><path d="M2 21h20M10 12h.01" /><path d="M14 3v18" /></svg>
export const Shield = (p) => <svg {...S(p)}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></svg>
export const Mail = (p) => <svg {...S(p)}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
export const Flame = (p) => <svg {...S(p)}><path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-2.5 1.2-4.3 3-6 .3 2 1.2 3 2.5 3.5C11 8.5 11 6 12 3z" /></svg>
export const Bolt = (p) => <svg {...S(p)}><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" /></svg>
export const Hourglass = (p) => <svg {...S(p)}><path d="M6 2h12M6 22h12M7 2c0 5 5 6 5 10S7 17 7 22M17 2c0 5-5 6-5 10s5 5 5 10" /></svg>

export function Logo({ size = 30 }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <radialGradient id="lg-glow" cx="50%" cy="60%" r="60%"><stop offset="0" stopColor="#ffcf73" /><stop offset=".6" stopColor="#ff8a1f" /><stop offset="1" stopColor="#ff5a1a" /></radialGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#0d1117" stroke="#2a3646" />
      <path d="M16 6c3.6 4.4 6.4 7.6 6.4 11.4a6.4 6.4 0 0 1-12.8 0C9.6 13.6 12.4 10.4 16 6z" fill="url(#lg-glow)" />
      <path d="M7 24.5h18" stroke="#d8f3ff" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/** Simple line icons for the AWS services we use (our own drawings, not AWS logos). */
export function AwsIcon({ k }) {
  const p = {
    iot: <><circle cx="12" cy="12" r="2.5" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" /></>,
    lambda: <path d="M6 20l6-11M9 4h2.5L18 20" />,
    db: <><ellipse cx="12" cy="6" rx="7" ry="2.5" /><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" /></>,
    geyser: <path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-2.5 1.2-4.3 3-6 .3 2 1.2 3 2.5 3.5C11 8.5 11 6 12 3z" />,
    clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></>,
    api: <path d="M4 8h12l-3-3M20 16H8l3 3" />,
    key: <><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3" /></>,
    web: <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16" /></>,
    chart: <path d="M4 20V4M4 20h16M8 16l4-5 3 3 5-7" />,
    stack: <path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5" />,
  }[k]
  return <svg {...S({ className: 'aws-ic' })}>{p}</svg>
}
