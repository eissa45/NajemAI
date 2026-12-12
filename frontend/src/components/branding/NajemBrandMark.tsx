import { cn } from '@/lib/utils';
import { HORIZONTAL, MONOGRAM, STACKED } from './logoPaths';

/**
 * The approved Najem AI logo, traced from the owner's brand board (brand/najem-logo-v1).
 * Every page draws it through this file, from the same vector data as the exported SVGs,
 * so it is never redrawn per page. Colours follow the theme through --logo-mark,
 * --logo-text and --logo-star (globals.css): the dark-background logo on the dark theme,
 * the primary logo on the light one. The letter stars are always champagne gold.
 */

const GOLD = '#C8A56A';
const ROYAL = '#3B0D6A';

function Mark({ mark, fill }: { mark: { transform: string; paths: readonly string[] }; fill: string }) {
  return (
    <g transform={mark.transform} fill={fill}>
      {mark.paths.map(d => <path key={d} d={d} />)}
    </g>
  );
}

/** The N-and-star monogram alone, in the theme's mark colour (or a fixed colour). */
export function NajemMonogram({ height = 32, color, className, title }: { height?: number; color?: string; className?: string; title?: string }) {
  const [, , w, h] = MONOGRAM.viewBox.split(' ').map(Number);
  return (
    <svg
      viewBox={MONOGRAM.viewBox}
      width={(height * w) / h}
      height={height}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <Mark mark={MONOGRAM} fill={color ?? 'var(--logo-mark)'} />
    </svg>
  );
}

/** The app icon: a royal-purple rounded square with the champagne-gold monogram. Fixed colours. */
export function NajemMarkSvg({ size = 48, className, title }: { size?: number; className?: string; title?: string }) {
  const [, , w, h] = MONOGRAM.viewBox.split(' ').map(Number);
  const mw = 1024 * 0.64;
  const mh = (mw * h) / w;
  return (
    <svg
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect width="1024" height="1024" rx="230.4" fill={ROYAL} />
      <g transform={`translate(${(1024 - mw) / 2} ${(1024 - mh) / 2 + 10.24}) scale(${mw / w})`}>
        <Mark mark={MONOGRAM} fill={GOLD} />
      </g>
    </svg>
  );
}

function Lockup({ data, height, className }: { data: typeof HORIZONTAL | typeof STACKED; height: number; className?: string }) {
  const [, , w, h] = data.viewBox.split(' ').map(Number);
  return (
    <svg
      viewBox={data.viewBox}
      width={(height * w) / h}
      height={height}
      className={cn('shrink-0 select-none', className)}
      role="img"
      aria-label="Najem AI — نجم للذكاء الاصطناعي"
    >
      <Mark mark={data.mark} fill="var(--logo-mark)" />
      {'rule' in data && <rect x={data.rule[0]} y={data.rule[1]} width={data.rule[2]} height={data.rule[3]} fill={GOLD} />}
      <path d={data.english} fill="var(--logo-text)" />
      <path d={data.arabic} fill="var(--logo-text)" />
      {data.letterStars.map(d => <path key={d} d={d} fill={GOLD} />)}
    </svg>
  );
}

export function NajemBrandMark({
  variant = 'logo',
  height = 48,
  className,
}: {
  /** logo: monogram | English over Arabic. stacked: the primary logo. mark: the monogram. icon: the app icon. */
  variant?: 'logo' | 'stacked' | 'mark' | 'icon';
  height?: number;
  className?: string;
  /** Kept for callers of the earlier image version; the SVG needs no preload. */
  priority?: boolean;
}) {
  if (variant === 'icon') return <NajemMarkSvg size={height} className={className} title="Najem AI" />;
  if (variant === 'mark') return <NajemMonogram height={height} className={className} title="Najem AI" />;
  return <Lockup data={variant === 'stacked' ? STACKED : HORIZONTAL} height={height} className={className} />;
}
