'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale, useT } from '@/lib/useT';
import { DEPTHS, depthHint, depthLabel, type Depth } from '@/types/chat';

type Props = {
  depth: Depth;
  onDepth: (depth: Depth) => void;
};

// Where the sparkles sit on the track, as percentages of its width and height.
const SPARKS = [
  [9, 62], [17, 38], [29, 55], [41, 30], [52, 66], [63, 42], [74, 58], [86, 34],
] as const;

const TONE: Record<Depth, string> = { low: 'text-iris', medium: 'text-iris', high: 'text-gold', max: 'text-gold' };

/**
 * The search level, behind one pill in the composer. The pill opens a small panel with the
 * level's name and a slider from the quickest answer to the deepest. The server picks the model.
 */
export function DepthPicker({ depth, onDepth }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const locale = useLocale();
  const t = useT();
  const label = depthLabel(depth, locale);
  const hint = depthHint(depth, locale);

  useEffect(() => {
    if (!open) return;
    slider.current?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={root} className="ms-auto min-w-0 sm:relative">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex max-w-full items-center gap-2 rounded-full bg-tint/[0.06] px-4 py-2 text-sm text-ink transition-colors hover:bg-tint/[0.1] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className="shrink-0 whitespace-nowrap">{t('درجة البحث:', 'Search level:')}</span>
        <span className={cn('shrink-0 whitespace-nowrap font-semibold', TONE[depth])}>{label}</span>
      </button>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label={t('درجة البحث', 'Search level')}
          className="absolute inset-x-0 bottom-full z-30 mb-3 sm:inset-x-auto sm:end-0 sm:w-[22rem] rounded-3xl bg-abyss p-5 shadow-raised"
        >
          <Zap className="absolute start-5 top-5 h-5 w-5 text-mist/70" aria-hidden />

          <div className="flex flex-col items-center gap-1 px-8 text-center">
            <p className={cn('text-xl font-semibold leading-8', TONE[depth])} aria-live="polite">{label}</p>
          </div>

          <div className="relative mt-5 h-11 rounded-full bg-gradient-to-l ltr:bg-gradient-to-r from-brand-deep via-iris to-gold shadow-well">
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full" aria-hidden>
              {SPARKS.map(([x, y], index) => (
                <span
                  key={x}
                  className="absolute h-[3px] w-[3px] animate-twinkle rounded-full bg-tint/80 motion-reduce:animate-none"
                  style={{ insetInlineStart: `${x}%`, top: `${y}%`, animationDelay: `${index * 0.4}s` }}
                />
              ))}
            </div>
            <input
              ref={slider}
              type="range"
              min={0}
              max={DEPTHS.length - 1}
              step={1}
              value={DEPTHS.indexOf(depth)}
              onChange={event => onDepth(DEPTHS[Number(event.target.value)])}
              aria-label={t('درجة البحث', 'Search level')}
              aria-valuetext={`${label}: ${hint}`}
              className={cn(
                'absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/80',
                '[&::-webkit-slider-runnable-track]:h-full [&::-webkit-slider-runnable-track]:bg-transparent',
                '[&::-webkit-slider-thumb]:h-11 [&::-webkit-slider-thumb]:w-11 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink [&::-webkit-slider-thumb]:shadow-[0_2px_10px_rgb(0_0_0/0.45)]',
                '[&::-moz-range-track]:h-full [&::-moz-range-track]:bg-transparent',
                '[&::-moz-range-thumb]:h-11 [&::-moz-range-thumb]:w-11 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-ink [&::-moz-range-thumb]:shadow-[0_2px_10px_rgb(0_0_0/0.45)]',
              )}
            />
          </div>

          <p className="mt-3 text-center text-xs leading-6 text-mist">{hint}</p>
        </div>
      )}
    </div>
  );
}
