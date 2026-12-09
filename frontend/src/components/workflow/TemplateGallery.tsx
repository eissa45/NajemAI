'use client';

import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { AUTOMATION_TEMPLATES, TEMPLATE_AREAS, templateAreaLabel, templateText, type AutomationTemplate, type TemplateArea, type TemplateGroup } from '@/lib/agents/templates';
import { findAgent } from '@/lib/agents/catalog';
import { normalize } from '@/lib/agents/semanticRouter';
import { cn } from '@/lib/utils';
import { useLocale, useT } from '@/lib/useT';

const DOT: Record<TemplateGroup, string> = {
  cross: 'bg-ink',
  finance: 'bg-accent',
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
  const t = useT();
  const locale = useLocale();
  const en = locale === 'en';
  const agentName = (id: string) => {
    const agent = findAgent(id);
    return agent ? (en ? agent.name_en : agent.name_ar) : id;
  };

  const q = normalize(query.trim());
  const templates = useMemo(
    () =>
      AUTOMATION_TEMPLATES.filter(
        x =>
          x.kind === kind &&
          (area === 'all' || x.area === area) &&
          (!q || normalize(`${x.title} ${x.prompt} ${x.title_en} ${x.prompt_en} ${x.agents.join(' ')}`).includes(q)),
      ),
    [area, kind, q],
  );
  const count = (k: AutomationTemplate['kind']) => AUTOMATION_TEMPLATES.filter(x => x.kind === k).length;

  return (
    <NeuroCard className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-base font-bold">{t('مكتبة الأتمتة', 'Automation library')}</h2>
        <NeuroPill className="tabular-nums">{AUTOMATION_TEMPLATES.length} {t('نموذجاً', 'templates')}</NeuroPill>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-full bg-night/50 p-1 shadow-well" role="group" aria-label={t('نوع النموذج', 'Template type')}>
          {(['scenario', 'agent'] as const).map(k => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                kind === k ? 'bg-glass text-ink shadow-raised-sm' : 'text-mist hover:text-ink',
              )}
            >
              {k === 'scenario' ? t('أتمتة جاهزة', 'Ready automations') : t('وكيل واحد', 'Single agent')} <span className="tabular-nums">({count(k)})</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/70" aria-hidden />
          <NeuroInput value={query} onChange={event => setQuery(event.target.value)} placeholder={t('ابحث في النماذج', 'Search templates')} aria-label={t('ابحث في النماذج', 'Search templates')} className="pe-9" />
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t('المجال', 'Area')}>
        <NeuroButton active={area === 'all'} aria-pressed={area === 'all'} onClick={() => setArea('all')} className="min-h-8 px-3 py-1 text-xs">{t('الكل', 'All')}</NeuroButton>
        {TEMPLATE_AREAS.map(a => (
          <NeuroButton key={a} active={area === a} aria-pressed={area === a} onClick={() => setArea(a)} className="min-h-8 px-3 py-1 text-xs">
            {templateAreaLabel(a, locale)}{' '}
            <span className="tabular-nums text-mist">({AUTOMATION_TEMPLATES.filter(x => x.kind === kind && x.area === a).length})</span>
          </NeuroButton>
        ))}
      </div>

      <ul className="scrollbar-thin relative -mx-1 grid max-h-[26rem] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto px-1 py-1 sm:grid-cols-2 2xl:grid-cols-3">
        {templates.map(x => {
          const text = templateText(x, locale);
          const agents = x.agents.map(agentName).join(en ? ', ' : '، ');
          return (
            <li key={x.id} className="min-w-0">
              <button
                type="button"
                onClick={() => onPick(x)}
                className="flex h-full w-full flex-col gap-2 rounded-2xl p-4 text-start shadow-raised-sm transition-shadow hover:shadow-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="flex items-center gap-2">
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', DOT[x.group])} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold">{text.title}</span>
                </span>
                <span className="line-clamp-2 text-xs leading-6 text-mist">{text.prompt}</span>
                <span className="mt-auto flex items-center gap-1.5 text-[11px] text-mist" title={agents}>
                  <Users className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{agents}</span>
                </span>
              </button>
            </li>
          );
        })}
        {!templates.length && <li className="col-span-full py-6 text-center text-xs text-mist">{t('لا يوجد نموذج مطابق.', 'No matching template.')}</li>}
      </ul>
    </NeuroCard>
  );
}
