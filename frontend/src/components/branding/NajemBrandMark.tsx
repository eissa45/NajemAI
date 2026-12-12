import { cn } from '@/lib/utils';
import { LOGO_HORIZONTAL, LOGO_ICON, LOGO_MONOGRAM } from './logoPaths';

/**
 * The approved Najem AI logo, traced from the owner's master artwork: the N monogram with its
 * star, «Najem AI» in Playfair Display and «نجم للذكاء الاصطناعي», with gold stars in place of the
 * dots of «j» and «ن». The N and the wordmarks follow the theme (royal purple on light, gold and
 * ivory on dark); the stars are always champagne gold, and the monogram's star twinkles softly.
 * The paths are generated: never redraw the logo here.
 */
function LogoSvg({ art, height, title, className }: { art: { viewBox: string; body: string }; height: number; title?: string; className?: string }) {
  const [, , w, h] = art.viewBox.split(' ').map(Number);
  return (
    <svg
      viewBox={art.viewBox}
      height={height}
      width={(height * w) / h}
      className={cn('najem-logo shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      dangerouslySetInnerHTML={{ __html: art.body }}
    />
  );
}

/** The application icon: the gold monogram on a royal-purple rounded square. */
export function NajemMarkSvg({ size = 48, className, title }: { size?: number; className?: string; title?: string }) {
  return <LogoSvg art={LOGO_ICON} height={size} className={className} title={title} />;
}

export function NajemBrandMark({
  variant = 'logo',
  height = 48,
  className,
}: {
  /** logo: the horizontal logo; icon: the app icon; monogram: the N and star alone. */
  variant?: 'logo' | 'icon' | 'monogram';
  height?: number;
  className?: string;
  /** Kept for callers of the earlier image version; the SVG needs no preload. */
  priority?: boolean;
}) {
  if (variant === 'icon') return <NajemMarkSvg size={height} className={className} title="Najem AI" />;
  if (variant === 'monogram') return <LogoSvg art={LOGO_MONOGRAM} height={height} className={className} title="Najem AI" />;
  return <LogoSvg art={LOGO_HORIZONTAL} height={height} className={className} title="Najem AI — نجم للذكاء الاصطناعي" />;
}
