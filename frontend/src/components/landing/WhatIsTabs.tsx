'use client';

import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

export type WhatIsTab = {
  key: string;
  title: string;
  body: string;
  panel: React.ReactNode;
};

/** Three plain-language answers to "what does Najem do"; each tab shows a real output beside it. */
export function WhatIsTabs({ tabs, label, leftToRight = false }: { tabs: WhatIsTab[]; label: string; leftToRight?: boolean }) {
  const [active, setActive] = useState(tabs[0].key);
  const base = useId();
  const current = tabs.find(tab => tab.key === active) ?? tabs[0];

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    // Right-to-left: ArrowLeft moves forward, ArrowRight moves back.
    const forward = leftToRight ? 'ArrowRight' : 'ArrowLeft';
    const back = leftToRight ? 'ArrowLeft' : 'ArrowRight';
    const step = event.key === forward || event.key === 'ArrowDown' ? 1 : event.key === back || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    setActive(next.key);
    document.getElementById(`${base}-tab-${next.key}`)?.focus();
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-10">
      <div role="tablist" aria-orientation="vertical" aria-label={label} className="flex flex-col gap-2">
        {tabs.map((tab, index) => {
          const selected = tab.key === active;
          return (
            <button
              key={tab.key}
              id={`${base}-tab-${tab.key}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`${base}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.key)}
              onKeyDown={event => onKeyDown(event, index)}
              className={cn(
                'rounded-[18px] px-5 py-4 text-start transition-[background-color,box-shadow]',
                selected ? 'bg-glass shadow-raised' : 'hover:bg-white/[0.03]',
              )}
            >
              <span className={cn('block text-base font-semibold', selected ? 'text-ink' : 'text-mist')}>{tab.title}</span>
              {selected && <span className="mt-2 block text-sm leading-7 text-mist">{tab.body}</span>}
            </button>
          );
        })}
      </div>
      <div
        id={`${base}-panel`}
        role="tabpanel"
        aria-labelledby={`${base}-tab-${current.key}`}
        className="min-w-0 rounded-panel bg-night/50 p-5 shadow-well sm:p-8"
      >
        {current.panel}
      </div>
    </div>
  );
}
