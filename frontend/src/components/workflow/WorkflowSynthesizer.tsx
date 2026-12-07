'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Loader2, Search, ShieldCheck, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { SandboxModal } from '@/components/workflow/SandboxModal';
import { AGENTS_CATALOG, COMPANIES, NAJEM_CATALOG } from '@/lib/agents/catalog';
import { buildDag, normalize } from '@/lib/agents/semanticRouter';
import type { CompanyId, OllamaHealth, WorkflowDag } from '@/types/automation';
import { cn } from '@/lib/utils';

const EXAMPLES = [
  'أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى للمحكمة',
  'تدقيق فواتير الموردين وحساب ضريبة القيمة المضافة وترحيلها إلى دفتر الأستاذ',
  'متابعة شحنات المورد وإرسال تصعيد واتساب عند التأخير',
];

const SHORT_COMPANY: Record<CompanyId, string> = {
  finance: 'المالية والمحاسبة',
  legal: 'القضائية والامتثال',
  operations: 'العمليات والتنفيذ',
};

/** Prompt bar, 149-agent picker and the six-stage DAG. */
export function WorkflowSynthesizer() {
  const [prompt, setPrompt] = useState('');
  const [forceLocal, setForceLocal] = useState(false);
  const [threshold, setThreshold] = useState(NAJEM_CATALOG.routing.threshold_aed);
  const [pinned, setPinned] = useState<string[]>([]);
  const [dag, setDag] = useState<WorkflowDag | null>(null);
  const [busy, setBusy] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const [health, setHealth] = useState<(OllamaHealth & { backend: boolean }) | null>(null);

  // Instant in-browser preview while typing; "synthesize" asks the server.
  const preview = useMemo(
    () => (prompt.trim().length >= 3 ? buildDag(prompt, NAJEM_CATALOG, { forceLocal, thresholdAed: threshold, pinned }) : null),
    [prompt, forceLocal, threshold, pinned],
  );
  const shown = dag ?? preview;

  useEffect(() => {
    let alive = true;
    (async () => {
      const response = await fetch('/api/orchestrator', { cache: 'no-store' }).catch(() => null);
      const body = await response?.json().catch(() => null);
      if (alive && response?.ok && body) setHealth(body);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => setDag(null), [prompt, forceLocal, threshold, pinned]);

  async function synthesize() {
    if (prompt.trim().length < 3) return;
    setBusy(true);
    try {
      const response = await fetch('/api/orchestrator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, force_local_ollama: forceLocal, threshold_aed: threshold, agent_ids: pinned }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) throw new Error(typeof body?.error === 'string' ? body.error : 'تعذر إنشاء سير العمل.');
      setDag(body);
      if (body.source === 'local') toast.info('الخادم غير متاح؛ تُعرض معاينة محلية من نفس الكتالوج.');
      else toast.success(`تم حفظ سير العمل رقم ${body.workflow_id}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر إنشاء سير العمل.');
    } finally {
      setBusy(false);
    }
  }

  const togglePin = (id: string) =>
    setPinned(previous => (previous.includes(id) ? previous.filter(p => p !== id) : previous.length >= 4 ? previous : [...previous, id]));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <NeuroCard className="flex flex-col gap-4">
          <label htmlFor="workflow-prompt" className="text-sm font-bold">صف سير العمل المطلوب</label>
          <NeuroTextarea
            id="workflow-prompt"
            rows={3}
            value={prompt}
            maxLength={4000}
            onChange={event => setPrompt(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) synthesize();
            }}
            placeholder="مثال: أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى للمحكمة"
          />
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map(example => (
              <NeuroButton key={example} onClick={() => setPrompt(example)} className="min-h-8 rounded-full px-3 py-1 text-xs font-medium">
                {example}
              </NeuroButton>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <NeuroButton active={forceLocal} onClick={() => setForceLocal(value => !value)}>
              <ShieldCheck className="h-4 w-4" />
              فرض النموذج المحلي
            </NeuroButton>
            <label className="flex min-w-0 max-w-full items-center gap-2 text-sm">
              <span className="whitespace-nowrap">حد الاعتماد (درهم)</span>
              <NeuroInput
                type="number"
                dir="ltr"
                min={0}
                step={1000}
                value={threshold}
                onChange={event => setThreshold(Math.max(0, Math.round(Number(event.target.value) || 0)))}
                className="w-32 min-w-0 shrink text-left tabular-nums"
              />
            </label>
            <NeuroButton tone="primary" onClick={synthesize} disabled={busy || prompt.trim().length < 3} className="ms-auto">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              إنشاء سير العمل
            </NeuroButton>
          </div>
        </NeuroCard>

        {shown ? (
          <DagView dag={shown} health={health} onSandbox={() => setSandbox(true)} />
        ) : (
          <NeuroCard inset className="py-10 text-center text-sm text-mist">
            اكتب وصفاً لسير العمل لتظهر المراحل الست والوكلاء المقترحون.
          </NeuroCard>
        )}
      </div>

      <AgentPicker pinned={pinned} onToggle={togglePin} />

      {sandbox && shown && <SandboxModal dag={shown} onClose={() => setSandbox(false)} />}
    </div>
  );
}

function DagView({ dag, health, onSandbox }: { dag: WorkflowDag; health: (OllamaHealth & { backend: boolean }) | null; onSandbox: () => void }) {
  const local = dag.engine.mode === 'ollama_local';
  return (
    <NeuroCard className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-base font-bold">مسار التنفيذ — 6 مراحل</h2>
        <NeuroPill tone={local ? 'sovereign' : 'info'} data-engine={dag.engine.mode}>
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
          {dag.engine.badge_ar}
        </NeuroPill>
        {local && health && (
          <NeuroPill tone={health.model ? 'success' : 'warning'}>
            {health.model ? 'النموذج المحلي جاهز' : 'النموذج المحلي غير متصل'}
          </NeuroPill>
        )}
        <NeuroPill>{dag.source === 'server' ? `محفوظ #${dag.workflow_id}` : 'معاينة'}</NeuroPill>
      </div>

      {dag.legal_context && (
        <p className="text-xs text-mist">
          سياق قضائي مكتشف ({dag.legal_keywords.join('، ')}): تبقى المعالجة على النموذج السيادي المحلي.
        </p>
      )}

      <ol className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 2xl:grid-cols-3" aria-label="مراحل سير العمل">
        {dag.stages.map((stage, index) => (
          <li key={stage.key} className="relative flex min-w-0 flex-col gap-2 rounded-2xl p-4 shadow-raised-sm" data-stage={stage.key}>
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums shadow-well">
                {stage.order}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-bold">{stage.title_ar}</span>
              {index < dag.stages.length - 1 && <ArrowLeft className="h-4 w-4 shrink-0 text-najem-cyan" aria-hidden />}
            </div>
            <p className="text-xs leading-6 text-mist">{stage.detail_ar}</p>
            {stage.key === 'agent_core' && (
              <ul className="flex flex-wrap gap-1.5">
                {dag.agents.map(agent => (
                  <li key={agent.id}>
                    <NeuroPill className="max-w-full font-medium" title={agent.name_en}>
                      <span className="truncate">{agent.name_ar}</span>
                    </NeuroPill>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>

      <div className="flex justify-end">
        <NeuroButton onClick={onSandbox}>تشغيل تجريبي في بيئة الاختبار</NeuroButton>
      </div>
    </NeuroCard>
  );
}

function AgentPicker({ pinned, onToggle }: { pinned: string[]; onToggle: (id: string) => void }) {
  const [company, setCompany] = useState<CompanyId | 'all'>('all');
  const [query, setQuery] = useState('');
  const q = normalize(query.trim());
  const agents = AGENTS_CATALOG.filter(
    agent =>
      (company === 'all' || agent.company === company) &&
      (!q || normalize(`${agent.name_ar} ${agent.name_en} ${agent.keywords.join(' ')}`).includes(q)),
  );

  return (
    <NeuroCard className="flex max-h-[calc(100dvh-10rem)] min-w-0 flex-col gap-3 xl:sticky xl:top-4">
      <div className="flex items-center gap-2">
        <h2 className="me-auto text-sm font-bold">كتالوج الوكلاء</h2>
        <NeuroPill className="tabular-nums">{AGENTS_CATALOG.length} وكيلاً</NeuroPill>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="الشركات">
        <NeuroButton active={company === 'all'} onClick={() => setCompany('all')} className="min-h-8 px-3 py-1 text-xs">الكل</NeuroButton>
        {COMPANIES.map(c => (
          <NeuroButton key={c.id} active={company === c.id} onClick={() => setCompany(c.id)} className="min-h-8 px-3 py-1 text-xs" title={c.domain}>
            {SHORT_COMPANY[c.id]} <span className="tabular-nums">({c.agent_count})</span>
          </NeuroButton>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/70" aria-hidden />
        <NeuroInput value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث عن وكيل" aria-label="ابحث عن وكيل" className="pe-9" />
      </div>
      <p className="text-xs text-mist">اختر حتى 4 وكلاء لتثبيتهم في نواة الوكلاء ({pinned.length}/4).</p>
      <ul className="scrollbar-thin relative -mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 py-1">
        {agents.map(agent => {
          const selected = pinned.includes(agent.id);
          return (
            <li key={agent.id}>
              <button
                type="button"
                onClick={() => onToggle(agent.id)}
                aria-pressed={selected}
                disabled={!selected && pinned.length >= 4}
                className={cn(
                  'flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-start text-sm transition-shadow disabled:opacity-50',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan',
                  selected ? 'shadow-well' : 'shadow-raised-sm hover:shadow-raised',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{agent.name_ar}</span>
                  <span className="block truncate text-xs text-mist" dir="ltr">{agent.name_en}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-mist" dir="ltr">{agent.id}</span>
                {selected && <X className="h-3.5 w-3.5 shrink-0" aria-label="إزالة" />}
              </button>
            </li>
          );
        })}
        {!agents.length && <li className="py-6 text-center text-xs text-mist">لا يوجد وكيل مطابق.</li>}
      </ul>
    </NeuroCard>
  );
}
