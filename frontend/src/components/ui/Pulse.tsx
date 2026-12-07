import { cn } from '@/lib/utils';

/**
 * A live dot: the core stays lit while a ring breathes out of it, so a section that is
 * working reads as alive at a glance. The ring hides when the person prefers less motion.
 * Pass the colour as a background class (for example a company's COMPANY_DOT class).
 */
export function Pulse({ className, size = 'sm', label }: { className?: string; size?: 'sm' | 'md'; label?: string }) {
  const box = size === 'md' ? 'h-2.5 w-2.5' : 'h-2 w-2';
  return (
    <span className={cn('relative inline-flex shrink-0', box)} role={label ? 'status' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className={cn('absolute inset-0 rounded-full opacity-70 animate-beacon motion-reduce:hidden', className)} />
      <span className={cn('relative inline-flex rounded-full shadow-[0_0_8px_currentColor]', box, className)} />
    </span>
  );
}
