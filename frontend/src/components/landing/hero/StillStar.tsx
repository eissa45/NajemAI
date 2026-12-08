import { STAR_RADIUS, type HeroLayout } from './layout';

/**
 * The opening shot as a drawing: the same tiles in the same places as the 3D star.
 * It is what paints first, and what stays when motion is reduced or WebGL is unavailable.
 */

const W = 1200;
const H = 900;
const UNIT = 64;
const CX = W / 2;
const CY = 330;
const FLOOR = CY + (STAR_RADIUS + 1.55) * UNIT;

export function StillStar({ layout, className }: { layout: HeroLayout; className?: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className={className} aria-hidden focusable="false">
      <defs>
        <radialGradient id="still-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#C8A56A" stopOpacity="0.28" />
          <stop offset="55%" stopColor="#C8A56A" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#C8A56A" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="still-pool" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFD08A" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#C8A56A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="still-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#16120f" />
          <stop offset="100%" stopColor="#0d0b0e" />
        </linearGradient>
        <filter id="still-glow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>

      <rect width={W} height={H} fill="#0d0b0e" />
      <circle cx={CX} cy={CY} r={STAR_RADIUS * UNIT * 2.3} fill="url(#still-halo)" />
      <rect y={FLOOR} width={W} height={H - FLOOR} fill="url(#still-floor)" />
      <ellipse cx={CX} cy={FLOOR + 26} rx={420} ry={46} fill="url(#still-pool)" />

      {[true, false].map(blurred => (
        <g key={String(blurred)} filter={blurred ? 'url(#still-glow)' : undefined} opacity={blurred ? 0.9 : 1}>
          {layout.tiles.map((tile, i) => {
            if (blurred && !tile.hot) return null;
            const width = tile.size[0] * UNIT;
            const height = tile.size[1] * UNIT;
            return (
              <rect
                key={i}
                x={-width / 2}
                y={-height / 2}
                width={width}
                height={height}
                rx={1.5}
                fill={tile.hot ? (tile.heat > 0.6 ? '#FFE2B0' : '#E2B878') : '#4A3A26'}
                opacity={tile.hot ? 0.55 + tile.heat * 0.45 : 0.95}
                transform={`translate(${(CX + tile.star[0] * UNIT).toFixed(1)} ${(CY - tile.star[1] * UNIT).toFixed(1)}) rotate(${((-tile.rot[2] * 180) / Math.PI).toFixed(1)})`}
              />
            );
          })}
        </g>
      ))}

      {/* People, for scale. */}
      <g fill="#050506">
        {[-150, -128, 96, 204, -236].map((x, i) => (
          <g key={x} transform={`translate(${CX + x} ${FLOOR + 8 + (i % 3) * 5})`}>
            <rect x={-4} y={-22} width={8} height={24} rx={3} />
            <circle cx={0} cy={-27} r={4.2} />
          </g>
        ))}
      </g>
    </svg>
  );
}
