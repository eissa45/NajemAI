import Image from 'next/image';
import { cn } from '@/lib/utils';

/**
 * The official Najem AI lockup and standalone N symbol, served unchanged from
 * public/assets/branding (byte-identical copies of backend/public/assets/images/branding).
 * Only the rendered size changes; the aspect ratio is always the artwork's own.
 */
const ART = {
  logo: { src: '/assets/branding/najem-logo.png', width: 1328, height: 640, alt: 'نجم للذكاء الاصطناعي — Najem AI' },
  icon: { src: '/assets/branding/najem-icon.png', width: 800, height: 800, alt: 'Najem AI' },
} as const;

export function NajemBrandMark({
  variant = 'logo',
  height = 48,
  className,
  priority,
}: {
  variant?: keyof typeof ART;
  height?: number;
  className?: string;
  priority?: boolean;
}) {
  const art = ART[variant];
  const width = Math.round((art.width / art.height) * height);
  return (
    <Image
      src={art.src}
      alt={art.alt}
      width={width}
      height={height}
      priority={priority}
      className={cn('select-none object-contain', className)}
      style={{ width, height }}
      draggable={false}
    />
  );
}
