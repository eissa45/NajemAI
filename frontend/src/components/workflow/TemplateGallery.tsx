'use client';

import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { AUTOMATION_TEMPLATES, TEMPLATE_AREAS, TEMPLATE_AREA_LABELS, type AutomationTemplate, type TemplateArea, type TemplateGroup } from '@/lib/agents/templates';
import { findAgent } from '@/lib/agents/catalog';
import { normalize } from '@/lib/agents/semanticRouter';
import { cn } from '@/lib/utils';

const DOT: Record<TemplateGroup, string> = {
  cross: 'bg-ink',
  finance: 'bg-najem-cyan',
  legal: 'bg-gold',
  operations: 'bg-iris',
  marketing: 'bg-rose-300',
  real_estate: 'bg-emerald-300',
};

/** Searchable library of ready-made automations; choosing one fills the prompt. */
export function TemplateGallery({ onPick }: { onPick: (template: AutomationTemplate) => void }) {
  const [area, setArea] = useState<TemplateArea | 'all'>('all');
  const [kind, setKind] = useState<AutomationTemplate['kind']>('scenario');
  const [query, setQuery] = useState('');

  const q = normalize(query.trim());
  const templates = useMemo(
    () =>
      AUTOMATION_TEMPLATES.filter(
        t =>
          t.kind === kind &&
          (area === 'all' || t.area === area) &&
          (!q || normalize(`${t.title} ${t.prompt} ${t.agents.join(' ')}`).includes(q)),
      ),
    [area, kind, q],
  );
  const count = (k: AutomationTemplate['kind']) => AUTOMATION_TEMPLATES.filter(t => t.kind === k).length;

  return (
    <NeuroCard className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-base font-bold">مكتبة الأتمتة</h2>
        <NeuroPill className="tabular-nums">{AUTOMATION_TEMPLATES.length} نموذجاً</NeuroPill>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-full bg-night/50 p-1 shadow-well" role="group" aria-label="نوع النموذج">
          {(['scenario', 'agent'] as const).map(k => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan',
                kind === k ? 'bg-glass text-ink shadow-raised-sm' : 'text-mist hover:text-ink',
              )}
            >
              {k === 'scenario' ? 'أتمتة جاهزة' : 'وكيل واحد'} <span className="tabular-nums">({count(k)})</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/70" aria-hidden />
          <NeuroInput value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث في النماذج" aria-label="ابحث في النماذج" className="pe-9" />
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="المجال">
        <NeuroButton active={area === 'all'} aria-pressed={area === 'all'} onClick={() => setArea('all')} className="min-h-8 px-3 py-1 text-xs">الكل</NeuroButton>
        {TEMPLATE_AREAS.map(a => (
          <NeuroButton key={a} active={area === a} aria-pressed={area === a} onClick={() => setArea(a)} className="min-h-8 px-3 py-1 text-xs">
            {TEMPLATE_AREA_LABELS[a]}{' '}
            <span className="tabular-nums text-mist">({AUTOMATION_TEMPLATES.filter(t => t.kind === kind && t.area === a).length})</span>
          </NeuroButton>
        ))}
      </div>

      <ul className="scrollbar-thin relative -mx-1 grid max-h-[26rem] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto px-1 py-1 sm:grid-cols-2 2xl:grid-cols-3">
        {templates.map(t => (
          <li key={t.id} className="min-w-0">
            <button
              type="button"
              onClick={() => onPick(t)}
              className="flex h-full w-full flex-col gap-2 rounded-2xl p-4 text-start shadow-raised-sm transition-shadow hover:shadow-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan"
            >
              <span className="flex items-center gap-2">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', DOT[t.group])} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{t.title}</span>
              </span>
              <span className="line-clamp-2 text-xs leading-6 text-mist">{t.prompt}</span>
              <span className="mt-auto flex items-center gap-1.5 text-[11px] text-mist" title={t.agents.map(id => findAgent(id)?.name_ar ?? id).join('، ')}>
                <Users className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t.agents.map(id => findAgent(id)?.name_ar ?? id).join('، ')}</span>
              </span>
            </button>
          </li>
        ))}
        {!templates.length && <li className="col-span-full py-6 text-center text-xs text-mist">لا يوجد نموذج مطابق.</li>}
      </ul>
    </NeuroCard>
  );
}
