import { AGENTS_CATALOG } from '@/lib/agents/catalog';
import { COMPANY_HEX, COMPANY_ORDER } from '@/lib/agents/companyStyle';
import type { CompanyId } from '@/types/automation';

/**
 * The hero's signature: every agent is a point of light, grouped in one band per
 * company (right to left in catalogue order), each
 * sending a strand down to the star where the product sits. Positions are
 * seeded, so the server and the browser draw the same sky.
 */

const W = 1200;
const H = 620;
const FOCUS = { x: 600, y: 600 };

// Bands share the width in proportion to their agents, with a gap between them.
const GAP = 40;
const BANDS = (() => {
  const total = AGENTS_CATALOG.length;
  const usable = W - 80 - GAP * (COMPANY_ORDER.length - 1);
  let from = W - 40;
  const bands = {} as Record<CompanyId, { from: number; to: number; color: string; size: number }>;
  for (const company of COMPANY_ORDER) {
    const size = AGENTS_CATALOG.filter(agent => agent.company === company).length;
    const to = from - (usable * size) / total;
    bands[company] = { from, to, color: COMPANY_HEX[company], size };
    from = to - GAP;
  }
  return bands;
})();

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Star = { id: string; x: number; y: number; r: number; color: string; path: string; delay: number };

function sky(): Star[] {
  const random = seeded(149);
  const counters: Record<string, number> = {};
  return AGENTS_CATALOG.map((agent, index) => {
    const band = BANDS[agent.company];
    const i = (counters[agent.company] = (counters[agent.company] ?? -1) + 1);
    const t = (i + random() * 0.8) / Math.max(1, band.size);
    const x = band.from + (band.to - band.from) * t;
    // Bands dip towards the centre so the whole sky bows over the headline.
    const bow = Math.abs(x - W / 2) / (W / 2);
    const y = 40 + (1 - bow) * 60 + random() * 120;
    const path = `M${x.toFixed(1)} ${y.toFixed(1)} C${x.toFixed(1)} ${(y + 260).toFixed(1)} ${FOCUS.x} ${FOCUS.y - 300} ${FOCUS.x} ${FOCUS.y}`;
    return { id: agent.id, x, y, r: 1.3 + random() * 1.6, color: band.color, path, delay: (index % 37) * 0.035 };
  });
}

const STARS = sky();

// A few strands per company carry a travelling light down to the star: the companies at work.
const PULSES = STARS.filter((_, index) => index % 9 === 0).map((star, i) => ({ ...star, begin: (i * 0.73) % 6, dur: 3.4 + (i % 5) * 0.45 }));

export function Constellation({ className }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin slice" className={className} aria-hidden focusable="false">
      <defs>
        <radialGradient id="najem-focus" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFF4DC" stopOpacity="0.95" />
          <stop offset="25%" stopColor="#C8A56A" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#C8A56A" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g fill="none" strokeWidth="0.8" strokeLinecap="round">
        {STARS.map(star => (
          <path
            key={star.id}
            d={star.path}
            stroke={star.color}
            strokeOpacity="0.2"
            pathLength={1}
            strokeDasharray="1"
            className="animate-draw"
            style={{ animationDelay: `${star.delay}s` }}
          />
        ))}
      </g>
      <g>
        {STARS.map((star, index) => (
          <circle
            key={star.id}
            cx={star.x}
            cy={star.y}
            r={star.r}
            fill={star.color}
            style={{
              animation: index % 3 === 0
                ? `appear 1.2s ease-out ${star.delay}s both, twinkle ${2.6 + (index % 5) * 0.4}s ease-in-out ${star.delay + 1.4}s infinite`
                : `appear 1.2s ease-out ${star.delay}s both`,
            }}
          >
            <title>{star.id}</title>
          </circle>
        ))}
      </g>
      <g className="motion-reduce:hidden">
        {PULSES.map(pulse => (
          <circle key={pulse.id} r="2.4" fill={pulse.color} opacity="0">
            <animateMotion dur={`${pulse.dur}s`} begin={`${2.4 + pulse.begin}s`} repeatCount="indefinite" path={pulse.path} />
            <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.8;1" dur={`${pulse.dur}s`} begin={`${2.4 + pulse.begin}s`} repeatCount="indefinite" />
          </circle>
        ))}
      </g>
      <circle cx={FOCUS.x} cy={FOCUS.y} r="70" fill="url(#najem-focus)" className="animate-appear" style={{ animationDelay: '1.4s' }} />
      <circle
        cx={FOCUS.x}
        cy={FOCUS.y}
        r="46"
        fill="url(#najem-focus)"
        style={{ transformBox: 'fill-box', transformOrigin: 'center', animation: 'breathe 4s ease-in-out 2.6s infinite' }}
      />
    </svg>
  );
}
