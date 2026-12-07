import { useId } from 'react';
import { cn } from '@/lib/utils';

/** The two pieces of one half of the monogram; the other half is the same, turned 180°. */
const HALF = [
  'M390 227 L262 227 Q222 227 221 264 L266 398 L264 409 L157 409 A57.5 57.5 0 0 0 157 524 L212 524 Z',
  'M390 227 L592 227 L487.5 401 Z',
];
const MARK = 'translate(437 410) scale(1.07) translate(-437 -410)';

/**
 * The Najem AI monogram from the owner's logo: an N cut through two offset ribbons, on a
 * rounded tile. Recoloured to the brand identity: a royal-to-deep-purple tile and a
 * champagne-gold mark. Drawn as SVG so it stays crisp at any size.
 */
export function NajemMarkSvg({ size = 48, className, title }: { size?: number; className?: string; title?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const tile = `t${id}`;
  const gold = `g${id}`;
  return (
    <svg
      viewBox="52 25 770 770"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7A3FCC" />
          <stop offset="0.5" stopColor="#5A24A6" />
          <stop offset="1" stopColor="#3B0D6A" />
        </linearGradient>
        <linearGradient id={gold} gradientUnits="userSpaceOnUse" x1="100" y1="227" x2="775" y2="593">
          <stop offset="0" stopColor="#F1DCAB" />
          <stop offset="0.5" stopColor="#C8A56A" />
          <stop offset="1" stopColor="#A9844B" />
        </linearGradient>
      </defs>
      <rect x="52" y="25" width="770" height="770" rx="170" fill={`url(#${tile})`} />
      <g transform={MARK} fill={`url(#${gold})`} stroke={`url(#${gold})`} strokeWidth="10" strokeLinejoin="round">
        {HALF.map(d => <path key={d} d={d} />)}
        <g transform="rotate(180 437 410)">
          {HALF.map(d => <path key={d} d={d} />)}
        </g>
      </g>
    </svg>
  );
}

export function NajemBrandMark({
  variant = 'logo',
  height = 48,
  className,
}: {
  variant?: 'logo' | 'icon';
  height?: number;
  className?: string;
  /** Kept for callers of the earlier image version; the SVG needs no preload. */
  priority?: boolean;
}) {
  if (variant === 'icon') return <NajemMarkSvg size={height} className={className} title="Najem AI" />;
  return (
    <span className={cn('inline-flex select-none items-center gap-2.5', className)} style={{ height }} role="img" aria-label="Najem AI 2.0 — نجم للذكاء الاصطناعي">
      <NajemMarkSvg size={height} />
      <span className="flex flex-col justify-center leading-none" aria-hidden dir="ltr">
        <span className="font-sans font-extrabold tracking-wide text-ink" style={{ fontSize: height * 0.42 }}>
          NAJEM <span className="text-accent">AI</span> 2.0
        </span>
        <span className="mt-1 text-ink/85" dir="rtl" style={{ fontSize: Math.max(9, height * 0.22) }}>نجم للذكاء الاصطناعي 2.0</span>
      </span>
    </span>
  );
}
