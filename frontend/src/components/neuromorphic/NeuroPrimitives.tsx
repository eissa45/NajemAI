import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * Tactile glass on the Najem night canvas. The depth model is the neuromorphic one,
 * translated to dark: raised (shadow-raised) for resting cards and buttons,
 * recessed (shadow-well) for pressed buttons and input wells.
 */

/** Page canvas for app screens: right-to-left Arabic on the night background. */
export function NeuroSurface({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div dir="rtl" lang="ar" className={cn('min-h-full text-ink', className)} {...props} />;
}

export function NeuroCard({ className, inset, ...props }: HTMLAttributes<HTMLDivElement> & { inset?: boolean }) {
  return (
    <div
      className={cn('rounded-panel p-5', inset ? 'bg-night/40 shadow-well' : 'bg-glass shadow-raised backdrop-blur-md', className)}
      {...props}
    />
  );
}

export const NeuroButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; tone?: 'default' | 'primary' }
>(function NeuroButton({ className, active, tone = 'default', type = 'button', ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={active}
      className={cn(
        'inline-flex min-h-10 items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold transition-[box-shadow,background-color,color]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-night',
        'disabled:cursor-not-allowed disabled:opacity-45',
        tone === 'primary'
          ? 'bg-najem-cyan text-night shadow-glow hover:bg-[#3fd0ea] active:bg-[#10a9c5]'
          : active
            ? 'bg-najem-cyan/10 text-najem-cyan shadow-well'
            : 'bg-glass text-ink/85 shadow-raised-sm hover:bg-white/[0.07] hover:text-ink active:shadow-well',
        className,
      )}
      {...props}
    />
  );
});

export const NeuroInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function NeuroInput(
  { className, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      className={cn(
        'min-h-10 w-full rounded-[14px] bg-night/60 px-3 py-2 text-sm text-ink shadow-well placeholder:text-mist/60',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan',
        className,
      )}
      {...props}
    />
  );
});

export const NeuroTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function NeuroTextarea(
  { className, ...props },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cn(
        'w-full resize-none rounded-[18px] bg-night/60 px-4 py-3 text-sm leading-7 text-ink shadow-well placeholder:text-mist/60',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan',
        className,
      )}
      {...props}
    />
  );
});

const PILL_TONES = {
  neutral: 'text-ink/85',
  success: 'text-emerald-300',
  warning: 'text-amber-300',
  danger: 'text-red-300',
  sovereign: 'text-gold ring-1 ring-gold/30',
  info: 'text-najem-cyan',
} as const;

export function NeuroPill({
  className,
  tone = 'neutral',
  pulse,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof PILL_TONES; pulse?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-glass px-3 py-1 text-xs font-bold shadow-raised-sm',
        PILL_TONES[tone],
        pulse && 'animate-pulse',
        className,
      )}
      {...props}
    />
  );
}
