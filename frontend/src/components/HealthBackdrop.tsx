import { usePrefs } from "../stores/prefs";

/**
 * Decorative smart-healthcare scene drawn in SVG (no image files, no network): a navy field with a
 * circuit grid, connected sensor nodes, a heartbeat trace and a medical cross. Purely decorative —
 * the trace is an illustration, not data, and it is hidden from screen readers.
 */
export function HealthBackdrop({ className = "" }: { className?: string }) {
  const still = usePrefs((s) => s.reducedMotion || s.performance);
  // One heartbeat cycle repeated across the width.
  const beat = (x: number) =>
    `L${x} 150 L${x + 40} 150 L${x + 48} 140 L${x + 56} 150 L${x + 66} 150 L${x + 72} 162 L${x + 80} 70 L${x + 88} 188 L${x + 96} 150 L${x + 116} 150 L${x + 130} 132 L${x + 146} 150 L${x + 200} 150`;
  const trace = `M0 150 ${[0, 200, 400, 600, 800, 1000, 1200].map(beat).join(" ")}`;
  const nodes = [
    [930, 60], [1040, 110], [1120, 46], [1010, 210], [1150, 190], [890, 250], [1080, 280],
  ];
  const links = [[0, 1], [1, 2], [1, 3], [3, 4], [2, 4], [3, 5], [4, 6], [3, 6]];
  return (
    <svg className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} viewBox="0 0 1200 320" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id="hb-sky" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0b1f3f" />
          <stop offset="0.55" stopColor="#13386b" />
          <stop offset="1" stopColor="#0b6f78" />
        </linearGradient>
        <radialGradient id="hb-glow" cx="0.8" cy="0.35" r="0.55">
          <stop offset="0" stopColor="#38d6c8" stopOpacity="0.35" />
          <stop offset="1" stopColor="#38d6c8" stopOpacity="0" />
        </radialGradient>
        <pattern id="hb-grid" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M32 0H0V32" fill="none" stroke="#ffffff" strokeOpacity="0.06" />
          <circle cx="0" cy="0" r="1.2" fill="#ffffff" fillOpacity="0.18" />
        </pattern>
        <linearGradient id="hb-trace" x1="0" x2="1">
          <stop offset="0" stopColor="#5eead4" stopOpacity="0" />
          <stop offset="0.35" stopColor="#5eead4" stopOpacity="0.9" />
          <stop offset="1" stopColor="#93c5fd" stopOpacity="0.5" />
        </linearGradient>
        <linearGradient id="hb-shade" x1="0" x2="1">
          <stop offset="0" stopColor="#081a35" stopOpacity="0.75" />
          <stop offset="0.55" stopColor="#081a35" stopOpacity="0.2" />
          <stop offset="1" stopColor="#081a35" stopOpacity="0" />
        </linearGradient>
        <filter id="hb-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <rect width="1200" height="320" fill="url(#hb-sky)" />
      <rect width="1200" height="320" fill="url(#hb-grid)" />
      <rect width="1200" height="320" fill="url(#hb-glow)" />

      {/* circuit traces */}
      <g stroke="#7dd3fc" strokeOpacity="0.18" strokeWidth="1.5" fill="none">
        <path d="M0 270 H180 L210 240 H420 L440 260 H620" />
        <path d="M0 40 H120 L150 70 H330" />
        <path d="M640 300 H760 L790 270 H880" />
      </g>
      <g fill="#7dd3fc" fillOpacity="0.35">
        <circle cx="620" cy="260" r="3" /><circle cx="330" cy="70" r="3" /><circle cx="880" cy="270" r="3" />
      </g>

      {/* heartbeat trace: a soft glow under a crisp line */}
      <path d={trace} stroke="#5eead4" strokeOpacity="0.35" strokeWidth="6" fill="none" filter="url(#hb-blur)" />
      <path d={trace} stroke="url(#hb-trace)" strokeWidth="2.2" fill="none" strokeLinejoin="round" strokeDasharray="1400 1400" className={still ? "" : "hb-draw"} />

      {/* keeps the headline readable over the trace */}
      <rect width="1200" height="320" fill="url(#hb-shade)" />

      {/* connected sensor network */}
      <g stroke="#a5f3fc" strokeOpacity="0.35" strokeWidth="1.2">
        {links.map(([a, b]) => <line key={`${a}-${b}`} x1={nodes[a][0]} y1={nodes[a][1]} x2={nodes[b][0]} y2={nodes[b][1]} />)}
      </g>
      {nodes.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="11" fill="#5eead4" fillOpacity="0.12" className={still ? "" : "hb-ping"} style={{ animationDelay: `${i * 0.45}s`, transformOrigin: `${x}px ${y}px` }} />
          <circle cx={x} cy={y} r="4" fill="#e0f2fe" />
        </g>
      ))}

      {/* medical cross */}
      <g transform="translate(1040 110)">
        <circle r="34" fill="#ffffff" fillOpacity="0.08" stroke="#ffffff" strokeOpacity="0.25" />
        <path d="M-7 -20 H7 V-7 H20 V7 H7 V20 H-7 V7 H-20 V-7 H-7 Z" fill="#ffffff" fillOpacity="0.85" />
      </g>
    </svg>
  );
}
