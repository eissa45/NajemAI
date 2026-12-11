'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileText, Loader2, Lock, Minus, Paperclip, Plus, Search, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { SandboxModal } from '@/components/workflow/SandboxModal';
import { TemplateGallery } from '@/components/workflow/TemplateGallery';
import { AutomationWizard } from '@/components/workflow/AutomationWizard';
import { DEFAULT_SETUP, agentRole, stageSentence, stageTitles, type WorkflowSetup } from '@/lib/agents/plainWords';
import { AGENTS_CATALOG, COMPANIES, NAJEM_CATALOG, findAgent, agentSkills } from '@/lib/agents/catalog';
import { buildDag, normalize } from '@/lib/agents/semanticRouter';
import { editDag, lockReasonText, stagePolicy, type LockReason } from '@/lib/agents/dagEdit';
import { COMPANY_SHORT, COMPANY_SHORT_EN } from '@/lib/agents/companyStyle';
import { templateText, type AutomationTemplate } from '@/lib/agents/templates';
import { useLocale, useT } from '@/lib/useT';
import type { CompanyId, DagStage, OllamaHealth, StageKey, WorkflowDag } from '@/types/automation';
import { cn } from '@/lib/utils';

const ATTACH_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt';
const MAX_FILES = 10;
const MAX_BYTES = 20 * 1024 * 1024;

const fileSize = (bytes: number, en = false) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} ${en ? 'MB' : 'م.ب'}`
    : `${Math.max(1, Math.round(bytes / 1024))} ${en ? 'KB' : 'ك.ب'}`;

/**
 * On /en a template fills the prompt box with its English wording, but routing (agents, legal
 * context, approval policy, server) still uses the Arabic prompt while that text is unchanged:
 * the catalog and the policy match Arabic keywords.
 */
type RoutedPrompt = { shown: string; ar: string };

/** Prompt bar, agent picker and the workflow stages. */
export function WorkflowSynthesizer() {
  const t = useT();
  const locale = useLocale();
  const en = locale === 'en';
  const [prompt, setPrompt] = useState('');
  const [routed, setRouted] = useState<RoutedPrompt | null>(null);
  const [forceLocal, setForceLocal] = useState(false);
  const [threshold, setThreshold] = useState(NAJEM_CATALOG.routing.threshold_aed);
  const [pinned, setPinned] = useState<string[]>([]);
  const [dag, setDag] = useState<WorkflowDag | null>(null);
  const [busy, setBusy] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const [health, setHealth] = useState<(OllamaHealth & { backend: boolean }) | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [removedStages, setRemovedStages] = useState<StageKey[]>([]);
  const [removedAgents, setRemovedAgents] = useState<string[]>([]);
  const [setup, setSetup] = useState<WorkflowSetup>(DEFAULT_SETUP);
  const dagRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const promptBox = useRef<HTMLTextAreaElement>(null);

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const incoming = Array.from(list);
    const tooBig = incoming.filter(f => f.size > MAX_BYTES);
    if (tooBig.length) {
      toast.error(en
        ? `Files can be up to 20 MB: ${tooBig.map(f => f.name).join(', ')}`
        : `الحد الأقصى للملف 20 م.ب: ${tooBig.map(f => f.name).join('، ')}`);
    }
    setFiles(previous => {
      const names = new Set(previous.map(f => `${f.name}:${f.size}`));
      const next = [...previous, ...incoming.filter(f => f.size <= MAX_BYTES && !names.has(`${f.name}:${f.size}`))];
      if (next.length > MAX_FILES) toast.error(en ? `You can attach up to ${MAX_FILES} files.` : `يمكن إرفاق ${MAX_FILES} ملفات كحد أقصى.`);
      return next.slice(0, MAX_FILES);
    });
  }

  // What the router and the server get: the template's Arabic prompt while its English wording is untouched.
  const routePrompt = routed && prompt === routed.shown ? routed.ar : prompt;

  // Instant in-browser preview while typing; "synthesize" asks the server.
  const preview = useMemo(
    () => (routePrompt.trim().length >= 3 ? buildDag(routePrompt, NAJEM_CATALOG, { forceLocal, thresholdAed: threshold, pinned }) : null),
    [routePrompt, forceLocal, threshold, pinned],
  );
  const base = dag ?? preview;
  // Which steps this automation must keep depends on what it does (money, contracts, people, publishing).
  const policy = useMemo(() => (base ? stagePolicy(base, routePrompt) : {}), [base, routePrompt]);
  const shown = useMemo(() => (base ? editDag(base, removedStages, removedAgents, policy) : null), [base, removedStages, removedAgents, policy]);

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
  useEffect(() => setRemovedAgents([]), [prompt, pinned]);

  /** Drops the whole workflow: prompt, result, pinned agents, attachments and edits. */
  function cancel() {
    setPrompt('');
    setRouted(null);
    setDag(null);
    setPinned([]);
    setFiles([]);
    setRemovedStages([]);
    setRemovedAgents([]);
    setSetup(DEFAULT_SETUP);
    setSandbox(false);
    promptBox.current?.focus();
    toast.info(t('أُلغي سير العمل.', 'Workflow cancelled.'));
  }

  /** Fills the prompt box from a template: English wording on /en, Arabic prompt for routing. */
  function fillFromTemplate(template: AutomationTemplate) {
    const shown = templateText(template, locale).prompt;
    setPrompt(shown);
    setRouted(en ? { shown, ar: template.prompt } : null);
  }

  async function synthesize() {
    if (routePrompt.trim().length < 3) return;
    setBusy(true);
    try {
      const response = await fetch('/api/orchestrator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: routePrompt, force_local_ollama: forceLocal, threshold_aed: threshold, agent_ids: pinned, trigger: setup.trigger, notify: setup.notify }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذر إنشاء سير العمل.', 'Could not create the workflow.'));
      setDag(body);
      if (body.source === 'local') toast.info(t('الخادم غير متاح؛ تُعرض معاينة محلية من نفس الكتالوج.', 'The server is unavailable; showing a local preview from the same catalog.'));
      else toast.success(en ? `Workflow #${body.workflow_id} saved.` : `تم حفظ سير العمل رقم ${body.workflow_id}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('تعذر إنشاء سير العمل.', 'Could not create the workflow.'));
    } finally {
      setBusy(false);
    }
  }

  const togglePin = (id: string) =>
    setPinned(previous => (previous.includes(id) ? previous.filter(p => p !== id) : previous.length >= 4 ? previous : [...previous, id]));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <AutomationWizard
          initialThreshold={threshold}
          onApply={({ template, setup: chosen, threshold: limit }) => {
            fillFromTemplate(template);
            setPinned([]);
            setRemovedStages([]);
            setSetup(chosen);
            setThreshold(limit);
            requestAnimationFrame(() => dagRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
          }}
        />

        <NeuroCard className="flex flex-col gap-4">
          <label htmlFor="workflow-prompt" className="text-sm font-bold">{t('أو اكتب ما تريد بكلماتك', 'Or describe what you want in your own words')}</label>
          <div
            className="relative"
            onDragOver={event => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
              event.preventDefault();
              setDragging(false);
              addFiles(event.dataTransfer.files);
            }}
          >
            <NeuroTextarea
              ref={promptBox}
              id="workflow-prompt"
              rows={3}
              value={prompt}
              maxLength={4000}
              onChange={event => setPrompt(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) synthesize();
              }}
              placeholder={t(
                'مثال: أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى للمحكمة، أو اختر نموذجاً من المكتبة',
                'For example: review a commercial supply contract and prepare a statement of claim for court, or pick a template from the library',
              )}
              className={cn('pb-12', dragging && 'ring-2 ring-accent')}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="absolute bottom-2.5 end-2.5 flex h-9 w-9 items-center justify-center rounded-full text-mist shadow-raised-sm transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-label={t('إرفاق ملفات', 'Attach files')}
              title={t('إرفاق ملفات (PDF، صور، Word، Excel، CSV)', 'Attach files (PDF, images, Word, Excel, CSV)')}
            >
              <Paperclip className="h-4 w-4" aria-hidden />
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={ATTACH_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={event => {
                addFiles(event.target.files);
                event.target.value = '';
              }}
            />
          </div>
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label={t('المرفقات', 'Attachments')}>
              {files.map(file => (
                <li key={`${file.name}:${file.size}`} className="flex max-w-full items-center gap-2 rounded-full bg-night/50 py-1 pe-1 ps-3 text-xs shadow-well">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 truncate" dir="auto">{file.name}</span>
                  <span className="shrink-0 tabular-nums text-mist">{fileSize(file.size, en)}</span>
                  <button
                    type="button"
                    onClick={() => setFiles(previous => previous.filter(f => f !== file))}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-mist hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-label={en ? `Remove ${file.name}` : `إزالة ${file.name}`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <NeuroButton active={forceLocal} onClick={() => setForceLocal(value => !value)}>
              <ShieldCheck className="h-4 w-4" />
              {t('سياق قانوني', 'Legal context')}
            </NeuroButton>
            <label className="flex min-w-0 max-w-full items-center gap-2 text-sm">
              <span className="whitespace-nowrap">{t('حد الاعتماد (درهم)', 'Approval limit (AED)')}</span>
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
            <NeuroButton active={threshold === 0} onClick={() => setThreshold(value => (value === 0 ? NAJEM_CATALOG.routing.threshold_aed : 0))}>
              {t('بدون سقف', 'No limit')}
            </NeuroButton>
            {(prompt || files.length > 0 || pinned.length > 0) && (
              <NeuroButton onClick={cancel} disabled={busy} className="ms-auto">
                <X className="h-4 w-4" />
                {t('إلغاء', 'Cancel')}
              </NeuroButton>
            )}
            <NeuroButton tone="primary" onClick={synthesize} disabled={busy || prompt.trim().length < 3} className={prompt || files.length > 0 || pinned.length > 0 ? '' : 'ms-auto'}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {t('إنشاء سير العمل', 'Create workflow')}
            </NeuroButton>
          </div>
        </NeuroCard>

        <TemplateGallery
          onPick={template => {
            fillFromTemplate(template);
            setPinned([]);
            promptBox.current?.focus();
            promptBox.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
        />

        {shown ? (
          <div ref={dagRef} className="scroll-mt-24">
          <DagView
            dag={shown}
            setup={setup}
            policy={policy}
            all={base?.stages ?? []}
            health={health}
            attachments={files.length}
            onSandbox={() => setSandbox(true)}
            onCancel={cancel}
            onRemoveStage={key => setRemovedStages(previous => [...previous, key])}
            onRestoreStage={key => setRemovedStages(previous => previous.filter(k => k !== key))}
            onRemoveAgent={id => setRemovedAgents(previous => [...previous, id])}
          />
          </div>
        ) : (
          <NeuroCard inset className="py-10 text-center text-sm text-mist">
            {t('اكتب وصفاً لسير العمل لتظهر المراحل الست والوكلاء المقترحون.', 'Describe the workflow to see the six stages and the suggested agents.')}
          </NeuroCard>
        )}
      </div>

      <AgentPicker pinned={pinned} onToggle={togglePin} />

      {sandbox && shown && <SandboxModal dag={shown} onClose={() => setSandbox(false)} />}
    </div>
  );
}

function DagView({
  dag,
  setup,
  all,
  health,
  attachments,
  onSandbox,
  onCancel,
  onRemoveStage,
  onRestoreStage,
  onRemoveAgent,
  policy,
}: {
  dag: WorkflowDag;
  setup: WorkflowSetup;
  policy: Partial<Record<StageKey, LockReason>>;
  all: DagStage[];
  health: (OllamaHealth & { backend: boolean }) | null;
  attachments: number;
  onSandbox: () => void;
  onCancel: () => void;
  onRemoveStage: (key: StageKey) => void;
  onRestoreStage: (key: StageKey) => void;
  onRemoveAgent: (id: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const en = locale === 'en';
  const titles = stageTitles(locale);
  const local = dag.engine.mode === 'ollama_local';
  const missing = all.filter(stage => !dag.stages.some(s => s.key === stage.key));
  // The engine badge comes from the router in Arabic only; English names the same two engines.
  const engineBadge = en
    ? (local ? (dag.engine.model === 'uae-court' ? 'Sovereign local (uae-court)' : 'Legal · organisation memory') : 'Cloud')
    : dag.engine.badge_ar;
  return (
    <NeuroCard className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-base font-bold">
          {en
            ? <>How the automation will work — <span className="tabular-nums">{dag.stages.length}</span> steps</>
            : <>كيف ستعمل الأتمتة — <span className="tabular-nums">{dag.stages.length}</span> خطوات</>}
        </h2>
        <NeuroPill tone={local ? 'sovereign' : 'info'} data-engine={dag.engine.mode}>
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
          {engineBadge}
        </NeuroPill>
        {local && dag.engine.model === 'uae-court' && health && (
          <NeuroPill tone={health.model ? 'success' : 'warning'}>
            {health.model ? t('النموذج المحلي جاهز', 'Local model ready') : t('النموذج المحلي غير متصل', 'Local model offline')}
          </NeuroPill>
        )}
        <NeuroPill>
          {dag.source === 'server'
            ? (en ? `Saved #${dag.workflow_id}` : `محفوظ #${dag.workflow_id}`)
            : t('معاينة', 'Preview')}
        </NeuroPill>
      </div>

      {dag.legal_context && (
        <p className="text-xs text-mist">
          {en
            ? `Legal request (${dag.legal_keywords.join(', ')}): handled on the in-country court model, and the text never goes to any cloud service.`
            : `طلب قانوني (${dag.legal_keywords.join('، ')}): يُعالَج على النموذج القضائي داخل الدولة، ولا يخرج النص إلى أي خدمة سحابية.`}
        </p>
      )}

      <ol className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 2xl:grid-cols-3" aria-label={t('مراحل سير العمل', 'Workflow stages')}>
        {dag.stages.map((stage, index) => (
          <li key={stage.key} className="relative flex min-w-0 flex-col gap-2 rounded-2xl p-4 shadow-raised-sm" data-stage={stage.key}>
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums shadow-well">
                {stage.order}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-bold" title={en ? stage.title_en : stage.title_ar}>{titles[stage.key]}</span>
              {policy[stage.key] ? (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center text-mist/70" title={lockReasonText(policy[stage.key]!, locale)}>
                  <Lock className="h-3.5 w-3.5" aria-hidden />
                  <span className="sr-only">{t('خطوة ضرورية:', 'Required step:')} {lockReasonText(policy[stage.key]!, locale)}</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onRemoveStage(stage.key)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-mist shadow-raised-sm hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-label={en ? `Remove the ${titles[stage.key]} step` : `حذف خطوة ${titles[stage.key]}`}
                  title={t('خطوة اختيارية: احذفها إن لم تحتجها', "Optional step: remove it if you don't need it")}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
              {index < dag.stages.length - 1 && <ArrowLeft className="h-4 w-4 shrink-0 text-accent ltr:rotate-180" aria-hidden />}
            </div>
            <p className="text-xs leading-6 text-mist">{stageSentence(stage.key, dag, setup, locale)}</p>
            {stage.key === 'decision_gate' && !policy.decision_gate && (
              <p className="text-xs leading-6 text-ink/70">
                {t(
                  'اختيارية هنا: هذه الأتمتة تقرأ وتُبلغ فقط، لا تحرّك أموالاً ولا تُلزم منشأتك.',
                  "Optional here: this automation only reads and reports. It doesn't move money or commit your business.",
                )}
              </p>
            )}
            {stage.key === 'trigger' && attachments > 0 && (
              <NeuroPill tone="info" className="self-start">
                <Paperclip className="h-3.5 w-3.5" aria-hidden />
                <span className="tabular-nums">{attachments}</span>{' '}
                {attachments === 1 ? t('مرفق', 'attachment') : t('مرفقات', 'attachments')}
              </NeuroPill>
            )}
            {stage.key === 'agent_core' && (
              <ul className="flex flex-wrap gap-1.5">
                {dag.agents.map(agent => {
                  const name = en ? agent.name_en : agent.name_ar;
                  return (
                    <li key={agent.id}>
                      <NeuroPill className="max-w-full gap-1 pe-1 font-medium" title={agentSkills(findAgent(agent.id)?.skills ?? [], locale) || agentRole(findAgent(agent.id)?.keywords ?? [], locale)}>
                        <span className="truncate">{name}</span>
                        {dag.agents.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onRemoveAgent(agent.id)}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-mist hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            aria-label={en ? `Remove the agent ${name}` : `إزالة الوكيل ${name}`}
                            title={t('إزالة الوكيل', 'Remove agent')}
                          >
                            <Minus className="h-3 w-3" aria-hidden />
                          </button>
                        )}
                      </NeuroPill>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-3">
        {missing.map(stage => (
          <NeuroButton key={stage.key} onClick={() => onRestoreStage(stage.key)} className="min-h-8 px-3 py-1 text-xs">
            <Plus className="h-3.5 w-3.5" />
            {en ? `Add step: ${titles[stage.key]}` : `إضافة خطوة ${titles[stage.key]}`}
          </NeuroButton>
        ))}
        <NeuroButton onClick={onCancel} className="ms-auto">
          <X className="h-4 w-4" />
          {t('إلغاء سير العمل', 'Cancel workflow')}
        </NeuroButton>
        <NeuroButton onClick={onSandbox}>{t('تشغيل تجريبي في بيئة الاختبار', 'Test run in the sandbox')}</NeuroButton>
      </div>
    </NeuroCard>
  );
}

function AgentPicker({ pinned, onToggle }: { pinned: string[]; onToggle: (id: string) => void }) {
  const t = useT();
  const locale = useLocale();
  const en = locale === 'en';
  const shortCompany = en ? COMPANY_SHORT_EN : COMPANY_SHORT;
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
        <h2 className="me-auto text-sm font-bold">{t('وكلاء نجم', 'Najem agents')}</h2>
        <NeuroPill className="tabular-nums">{AGENTS_CATALOG.length} {t('وكيلاً', 'agents')}</NeuroPill>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('الشركات', 'Companies')}>
        <NeuroButton active={company === 'all'} onClick={() => setCompany('all')} className="min-h-8 px-3 py-1 text-xs">{t('الكل', 'All')}</NeuroButton>
        {COMPANIES.map(c => (
          <NeuroButton key={c.id} active={company === c.id} onClick={() => setCompany(c.id)} className="min-h-8 px-3 py-1 text-xs" title={en ? c.name_en : c.domain}>
            {shortCompany[c.id]} <span className="tabular-nums">({c.agent_count})</span>
          </NeuroButton>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/70" aria-hidden />
        <NeuroInput value={query} onChange={event => setQuery(event.target.value)} placeholder={t('ابحث عن وكيل', 'Search agents')} aria-label={t('ابحث عن وكيل', 'Search agents')} className="pe-9" />
      </div>
      <p className="text-xs text-mist">
        {en
          ? `Choose up to 4 agents to work on your task (${pinned.length}/4).`
          : `اختر حتى 4 وكلاء يعملون على مهمتك (${pinned.length}/4).`}
      </p>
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
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  selected ? 'shadow-well' : 'shadow-raised-sm hover:shadow-raised',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{en ? agent.name_en : agent.name_ar}</span>
                  <span className="block truncate text-xs text-mist">{agentSkills(agent.skills, locale) || agentRole(agent.keywords, locale)}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-mist" dir="ltr">{agent.id}</span>
                {selected && <X className="h-3.5 w-3.5 shrink-0" aria-label={t('إزالة', 'Remove')} />}
              </button>
            </li>
          );
        })}
        {!agents.length && <li className="py-6 text-center text-xs text-mist">{t('لا يوجد وكيل مطابق.', 'No matching agent.')}</li>}
      </ul>
    </NeuroCard>
  );
}
