'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Play, X } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import type { DagStage, WorkflowDag } from '@/types/automation';
import { cn } from '@/lib/utils';
import { maskSensitive } from '@/lib/privacy/mask';
import { useLocale, useT } from '@/lib/useT';

type StageState = 'idle' | 'running' | 'done' | 'skipped' | 'failed';

const SAMPLE_PAYLOAD = JSON.stringify(
  {
    trigger: 'upload',
    document: 'supplier-invoice.pdf',
    supplier_iban: 'AE070331234567890123456',
    contact_emirates_id: '784-1990-1234567-8',
    grand_total_aed: 45000,
  },
  null,
  2,
);

const mask = maskSensitive;

const LOCAL_MODEL_OFF =
  'النموذج المحلي uae-court غير مشغّل على الخادم الآن، فجرت هذه الخطوة محاكاةً، ولم تُرسل البيانات إلى أي نموذج آخر.';
const LOCAL_MODEL_OFF_EN =
  'The local uae-court model is not running on the server right now, so this step was simulated. The data was not sent to any other model.';

const STATE_LABELS: Record<StageState, { ar: string; en: string }> = {
  idle: { ar: 'بانتظار التشغيل', en: 'Waiting' },
  running: { ar: 'قيد التنفيذ', en: 'Running' },
  done: { ar: 'تم', en: 'Done' },
  skipped: { ar: 'محاكاة', en: 'Simulated' },
  failed: { ar: 'تعذر', en: 'Failed' },
};

/**
 * Dry run of a synthesized DAG on a sample payload. Stages run one after another
 * in the browser; only the agent-core stage of a sovereign workflow calls the
 * real `uae-court` model, through the BFF. Nothing is posted to the ledger and
 * no WhatsApp message is sent.
 */
export function SandboxModal({ dag, onClose }: { dag: WorkflowDag; onClose: () => void }) {
  const [payload, setPayload] = useState(SAMPLE_PAYLOAD);
  const [states, setStates] = useState<Record<string, StageState>>({});
  const [log, setLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const t = useT();
  const locale = useLocale();
  const en = locale === 'en';
  const localModelOff = en ? LOCAL_MODEL_OFF_EN : LOCAL_MODEL_OFF;
  const amount = (total: number) => (en ? `AED ${total.toLocaleString('en-US')}` : `${total.toLocaleString('en-US')} درهم`);

  useEffect(() => {
    cancelled.current = false;
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled.current = true;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const write = (line: string) => setLog(previous => [...previous, line]);
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  async function runStage(stage: DagStage, parsed: Record<string, unknown>): Promise<StageState> {
    switch (stage.key) {
      case 'trigger':
        write(en
          ? `Payload received from "${String(parsed.trigger ?? 'upload')}".`
          : `استلام الحمولة من «${String(parsed.trigger ?? 'upload')}».`);
        return 'done';
      case 'privacy_guard': {
        const masked = mask(payload);
        write(masked === payload
          ? t('لا توجد بيانات شخصية تحتاج إلى إخفاء.', 'No personal data needs masking.')
          : t('تم إخفاء رقم الهوية الإماراتية والآيبان.', 'Emirates ID and IBAN numbers masked.'));
        return 'done';
      }
      case 'agent_core': {
        write(en
          ? `Agents: ${dag.agents.map(agent => agent.name_en).join(', ')}.`
          : `الوكلاء: ${dag.agents.map(agent => agent.name_ar).join('، ')}.`);
        // A legal workflow grounded in organisation memory has no local model to call here.
        if (dag.engine.mode !== 'ollama_local' || dag.engine.model !== 'uae-court') return 'done';
        // The sovereign model runs on the server only when its daemon is up. When it is not,
        // the test run carries on as a simulation: the data is not sent to any other model.
        const health = await fetch('/api/orchestrator', { cache: 'no-store' })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null);
        if (!health?.daemon || !health?.model) {
          write(localModelOff);
          return 'skipped';
        }
        const response = await fetch('/api/orchestrator', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'run_local', prompt: `حلّل الحمولة التالية باختصار:\n${mask(payload)}` }),
        });
        const body = await response.json().catch(() => null);
        if (response.status === 403 || response.status === 429) {
          // A plan limit or the rate limit: a real refusal the user has to act on.
          write(typeof body?.error === 'string' ? body.error : t('تعذر تشغيل النموذج المحلي الآن.', 'Could not run the local model right now.'));
          return 'failed';
        }
        if (!response.ok) {
          write(localModelOff);
          return 'skipped';
        }
        write(`uae-court: ${String(body.response).slice(0, 400)}`);
        return 'done';
      }
      case 'decision_gate': {
        const total = Number(parsed.grand_total_aed ?? 0);
        // A limit of 0 means no ceiling.
        const escalate = dag.threshold_aed > 0 && total > dag.threshold_aed;
        if (en) {
          write(escalate
            ? `Total ${amount(total)} is over the limit: WhatsApp escalation to management (simulated, nothing sent).`
            : dag.threshold_aed === 0
              ? `Total ${amount(total)}: approved automatically, this workflow has no limit.`
              : `Total ${amount(total)} is within the limit: approved automatically.`);
          return 'done';
        }
        write(escalate
          ? `الإجمالي ${total.toLocaleString('en-US')} درهم يتجاوز الحد: تصعيد واتساب للإدارة (محاكاة، لم يُرسل شيء).`
          : dag.threshold_aed === 0
            ? `الإجمالي ${total.toLocaleString('en-US')} درهم: اعتماد تلقائي، فلا سقف لهذا المسار.`
            : `الإجمالي ${total.toLocaleString('en-US')} درهم ضمن الحد: اعتماد تلقائي.`);
        return 'done';
      }
      case 'system_sync':
        write(t('قيود متوازنة جاهزة للترحيل (لم تُرحّل في وضع الاختبار).', 'Balanced entries ready to post (not posted in test mode).'));
        return 'skipped';
      case 'notification':
        write(t('إشعار لوحة المتابعة جاهز (لم يُرسل في وضع الاختبار).', 'Dashboard notification ready (not sent in test mode).'));
        return 'skipped';
    }
  }

  async function run() {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payload);
    } catch {
      setLog([t('الحمولة ليست JSON صالحاً.', 'The payload is not valid JSON.')]);
      return;
    }
    setRunning(true);
    setLog([]);
    setStates({});
    let failedAt: DagStage | null = null;
    for (const stage of dag.stages) {
      if (cancelled.current) return;
      setStates(previous => ({ ...previous, [stage.key]: 'running' }));
      await pause(350);
      const result = await runStage(stage, parsed).catch(() => 'failed' as const);
      setStates(previous => ({ ...previous, [stage.key]: result }));
      if (result === 'failed') {
        failedAt = stage;
        break;
      }
    }
    if (cancelled.current) return;
    write(en
      ? failedAt
        ? `Test run stopped at stage ${failedAt.order}: ${failedAt.title_en}.`
        : `Test run complete: ${dag.stages.length} stages.`
      : failedAt
        ? `توقف التشغيل التجريبي عند المرحلة ${failedAt.order}: ${failedAt.title_ar}.`
        : `اكتمل التشغيل التجريبي: ${dag.stages.length} مراحل.`);
    setRunning(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-night/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sandbox-title"
        dir={en ? 'ltr' : 'rtl'}
        lang={locale}
        onClick={event => event.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col gap-4 overflow-hidden rounded-3xl bg-glass p-6 text-ink shadow-raised focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="sandbox-title" className="min-w-0 truncate text-lg font-bold">{t('بيئة الاختبار — تشغيل تجريبي', 'Test environment — dry run')}</h2>
          <NeuroButton aria-label={t('إغلاق', 'Close')} onClick={onClose} className="h-10 w-10 shrink-0 px-0">
            <X className="h-4 w-4" />
          </NeuroButton>
        </div>

        <div className="scrollbar-thin relative grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-4 overflow-y-auto md:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-2 text-sm font-semibold">
            {t('الحمولة (JSON)', 'Payload (JSON)')}
            <NeuroTextarea dir="ltr" rows={12} value={payload} onChange={event => setPayload(event.target.value)} className="font-mono text-xs" />
          </label>

          <div className="flex min-w-0 flex-col gap-3">
            <ol className="flex flex-col gap-2">
              {dag.stages.map(stage => {
                const state = states[stage.key] ?? 'idle';
                return (
                  <li key={stage.key} className="flex items-center justify-between gap-2 rounded-2xl px-3 py-2 shadow-well">
                    <span className="min-w-0 flex-1 truncate text-sm">{stage.order}. {en ? stage.title_en : stage.title_ar}</span>
                    <NeuroPill
                      tone={state === 'done' ? 'success' : state === 'failed' ? 'warning' : 'neutral'}
                      pulse={state === 'running'}
                      className="shrink-0"
                    >
                      {STATE_LABELS[state][locale]}
                    </NeuroPill>
                  </li>
                );
              })}
            </ol>
            <NeuroCard inset className={cn('scrollbar-thin relative min-h-24 space-y-1 overflow-y-auto p-3 text-xs leading-6', !log.length && 'text-mist/80')}>
              {log.length ? log.map((line, i) => <p key={i}>{line}</p>) : t('سجل التنفيذ يظهر هنا.', 'The run log appears here.')}
            </NeuroCard>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-xs text-mist">{t('لا يُرحَّل شيء إلى الدفاتر ولا تُرسل رسائل في وضع الاختبار.', 'In test mode nothing is posted to the books and no messages are sent.')}</p>
          <NeuroButton tone="primary" onClick={run} disabled={running}>
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {t('تشغيل المراحل', 'Run the stages')}
          </NeuroButton>
        </div>
      </div>
    </div>
  );
}
