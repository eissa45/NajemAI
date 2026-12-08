'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DEPTHS, DEPTH_AR, DEPTH_HINT, type ChatProvider, type Depth } from '@/types/chat';

type Props = {
  depth: Depth;
  onDepth: (depth: Depth) => void;
  provider: ChatProvider;
  onProvider: (provider: ChatProvider) => void;
  /** Providers with a key; null while loading, empty when none is set. */
  providers: { id: string; label: string }[] | null;
};

// Where the sparkles sit on the track, as percentages of its width and height.
const SPARKS = [
  [9, 62], [17, 38], [29, 55], [41, 30], [52, 66], [63, 42], [74, 58], [86, 34],
] as const;

const TONE: Record<Depth, string> = { low: 'text-iris', medium: 'text-iris', high: 'text-gold', max: 'text-gold' };

/**
 * The search level and the model, behind one pill in the composer. The pill opens a small
 * panel: the level's name, the model, and a slider from the quickest answer to the deepest.
 */
export function DepthPicker({ depth, onDepth, provider, onProvider, providers }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const panelId = useId();

  const none = providers !== null && providers.length === 0;
  const model = none ? 'من ملفاتك' : provider === 'auto' ? 'تلقائي' : providers?.find(p => p.id === provider)?.label ?? 'تلقائي';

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
        className="flex max-w-full items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2 text-sm text-ink transition-colors hover:bg-white/[0.1] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className="sr-only">درجة البحث والنموذج:</span>
        <span className="min-w-0 truncate">{model}</span>
        <span className={cn('shrink-0 whitespace-nowrap font-semibold', TONE[depth])}>{DEPTH_AR[depth]}</span>
      </button>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="درجة البحث والنموذج"
          className="absolute inset-x-0 bottom-full z-30 mb-3 sm:inset-x-auto sm:end-0 sm:w-[22rem] rounded-3xl bg-abyss p-5 shadow-raised"
        >
          <Zap className="absolute start-5 top-5 h-5 w-5 text-mist/70" aria-hidden />

          <div className="flex flex-col items-center gap-1 px-8 text-center">
            <p className={cn('text-xl font-semibold leading-8', TONE[depth])} aria-live="polite">{DEPTH_AR[depth]}</p>
            {none ? (
              <p className="text-sm text-mist">لم يُضبط نموذج بعد، والإجابة من ملفاتك</p>
            ) : (
              <label className="relative flex items-center gap-1 text-sm text-mist transition-colors focus-within:text-ink hover:text-ink">
                <span className="sr-only">النموذج</span>
                <span aria-hidden>{model}</span>
                <ChevronLeft className="h-4 w-4" aria-hidden />
                <select
                  value={provider}
                  onChange={event => onProvider(event.target.value as ChatProvider)}
                  className="absolute inset-0 w-full cursor-pointer opacity-0"
                >
                  <option value="auto">تلقائي</option>
                  {(providers ?? []).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
            )}
          </div>

          <div className="relative mt-5 h-11 rounded-full bg-gradient-to-l from-brand-deep via-iris to-gold shadow-well">
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full" aria-hidden>
              {SPARKS.map(([x, y], index) => (
                <span
                  key={x}
                  className="absolute h-[3px] w-[3px] animate-twinkle rounded-full bg-white/80 motion-reduce:animate-none"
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
              aria-label="درجة البحث"
              aria-valuetext={`${DEPTH_AR[depth]}: ${DEPTH_HINT[depth]}`}
              className={cn(
                'absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/80',
                '[&::-webkit-slider-runnable-track]:h-full [&::-webkit-slider-runnable-track]:bg-transparent',
                '[&::-webkit-slider-thumb]:h-11 [&::-webkit-slider-thumb]:w-11 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink [&::-webkit-slider-thumb]:shadow-[0_2px_10px_rgb(0_0_0/0.45)]',
                '[&::-moz-range-track]:h-full [&::-moz-range-track]:bg-transparent',
                '[&::-moz-range-thumb]:h-11 [&::-moz-range-thumb]:w-11 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-ink [&::-moz-range-thumb]:shadow-[0_2px_10px_rgb(0_0_0/0.45)]',
              )}
            />
          </div>

          <p className="mt-3 text-center text-xs leading-6 text-mist">{DEPTH_HINT[depth]}</p>
        </div>
      )}
    </div>
  );
}
