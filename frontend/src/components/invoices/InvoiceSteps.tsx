'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Lock, Plus, RotateCcw, X } from 'lucide-react';
import { NeuroButton, NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { findAgent } from '@/lib/agents/catalog';
import { DEFAULT_STEPS, INVOICE_STEPS, type StepId } from '@/lib/invoices/invoiceSteps';
import { cn } from '@/lib/utils';

/** The procedure the invoice goes through; optional steps can be removed with ✕ and added back. */
export function InvoiceSteps({ steps, onChange }: { steps: StepId[]; onChange: (steps: StepId[]) => void }) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = INVOICE_STEPS.filter(s => steps.includes(s.id));
  const removed = INVOICE_STEPS.filter(s => !steps.includes(s.id));
  const changed = steps.length !== DEFAULT_STEPS.length;

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menuRef.current?.contains(event.target as Node)) setMenu(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);

  const remove = (id: StepId) => onChange(steps.filter(s => s !== id));
  const add = (id: StepId) => {
    onChange(INVOICE_STEPS.filter(s => s.id === id || steps.includes(s.id)).map(s => s.id));
    setMenu(false);
  };

  return (
    <NeuroCard className="flex min-w-0 flex-col gap-4 lg:col-span-2" aria-labelledby="invoice-steps-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="invoice-steps-title" className="me-auto text-base font-bold">خطوات الإجراء</h2>
        {changed && (
          <NeuroButton onClick={() => onChange(DEFAULT_STEPS)} className="min-h-8 px-3 py-1 text-xs">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            الخطوات الافتراضية
          </NeuroButton>
        )}
        <div className="relative" ref={menuRef}>
          <NeuroButton
            onClick={() => setMenu(open => !open)}
            disabled={!removed.length}
            aria-expanded={menu}
            aria-haspopup="menu"
            className="min-h-8 px-3 py-1 text-xs"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            إضافة خطوة
          </NeuroButton>
          {menu && removed.length > 0 && (
            <ul role="menu" className="absolute end-0 top-full z-20 mt-2 w-72 rounded-2xl bg-abyss p-2 shadow-raised">
              {removed.map(step => (
                <li key={step.id} role="none">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => add(step.id)}
                    className="flex w-full flex-col rounded-xl px-3 py-2 text-start hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan"
                  >
                    <span className="text-sm font-semibold">{step.title}</span>
                    <span className="text-xs text-mist">{step.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <ol className="flex flex-wrap items-stretch gap-2" aria-label="خطوات الإجراء بالترتيب">
        {active.map((step, index) => (
          <li key={step.id} className="flex min-w-0 items-center gap-2" data-step={step.id}>
            <div
              className={cn(
                'flex min-w-0 max-w-[16rem] items-start gap-2 rounded-2xl py-2.5 pe-2 ps-3 shadow-raised-sm',
                step.locked && 'bg-night/40',
              )}
              title={step.agent ? findAgent(step.agent)?.name_ar : undefined}
            >
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums shadow-well">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{step.title}</span>
                <span className="block truncate text-[11px] text-mist">{step.detail}</span>
              </span>
              {step.locked ? (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center text-mist" title="خطوة إلزامية يطبّقها الخادم">
                  <Lock className="h-3.5 w-3.5" aria-label="خطوة إلزامية" />
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => remove(step.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-mist transition-colors hover:bg-white/[0.06] hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan"
                  aria-label={`إزالة خطوة ${step.title}`}
                  title="إزالة الخطوة"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
            </div>
            {index < active.length - 1 && <ArrowLeft className="h-4 w-4 shrink-0 text-najem-cyan" aria-hidden />}
          </li>
        ))}
      </ol>
    </NeuroCard>
  );
}
