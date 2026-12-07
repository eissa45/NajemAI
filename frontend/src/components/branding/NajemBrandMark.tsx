import { useId } from 'react';
import { cn } from '@/lib/utils';

/**
 * The Najem AI mark from the brand identity: a champagne-gold ribbon N with a four-point
 * sparkle, and the lockup with the Playfair wordmark «Najem AI» over «نجم للذكاء الاصطناعي».
 * Drawn as SVG so it stays crisp on the plum night at any size. Replace the paths with the
 * official vector artwork when it is supplied; the API (variant, height) stays the same.
 */
export function NajemMarkSvg({ size = 48, className, title }: { size?: number; className?: string; title?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const gold = `g${id}`;
  const fold = `f${id}`;
  const spark = `s${id}`;
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F1DCAB" />
          <stop offset="45%" stopColor="#C8A56A" />
          <stop offset="100%" stopColor="#9C7A3E" />
        </linearGradient>
        <linearGradient id={fold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#8A6A33" />
          <stop offset="55%" stopColor="#C8A56A" />
          <stop offset="100%" stopColor="#E9D3A0" />
        </linearGradient>
        <radialGradient id={spark}>
          <stop offset="0%" stopColor="#FFF6E0" />
          <stop offset="100%" stopColor="#D9BC86" />
        </radialGradient>
      </defs>
      {/* Left stem, the folded diagonal ribbon, then the right stem in front. */}
      <path d="M10 54 L10 19 Q10 14 15 13 L19 12 L19 50 Q19 53 16 54 Z" fill={`url(#${gold})`} />
      <path d="M15 13 Q18 12 21 15 L50 47 Q52 50 49 52 L45 53 Q42 53 40 50 L12 19 Z" fill={`url(#${fold})`} />
      <path d="M41 51 L41 27 Q41 23 45 22 L50 21 L50 48 Q50 52 46 53 Z" fill={`url(#${gold})`} />
      <path d="M52 3 Q53.2 10.8 61 12 Q53.2 13.2 52 21 Q50.8 13.2 43 12 Q50.8 10.8 52 3 Z" fill={`url(#${spark})`} />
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
    <span className={cn('inline-flex select-none items-center gap-2.5', className)} style={{ height }} role="img" aria-label="Najem AI — نجم للذكاء الاصطناعي">
      <NajemMarkSvg size={height} />
      <span className="flex flex-col justify-center leading-none" aria-hidden dir="ltr">
        <span className="text-foil font-display font-semibold tracking-tight" style={{ fontSize: height * 0.42 }}>Najem AI</span>
        <span className="mt-1 text-ink/85" dir="rtl" style={{ fontSize: Math.max(9, height * 0.2) }}>نجم للذكاء الاصطناعي</span>
      </span>
    </span>
  );
}
