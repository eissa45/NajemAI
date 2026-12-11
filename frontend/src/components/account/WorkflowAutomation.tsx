'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, Play } from 'lucide-react';
import { Markdown } from '@/components/chat/Markdown';
import { NeuroButton, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { notifyLabels, triggerLabels } from '@/lib/agents/plainWords';
import { skillName } from '@/lib/agents/catalog';
import { useT } from '@/lib/useT';
import type { SavedWorkflow } from '@/types/account';
import type { ChannelStatus, RunStatus, WorkflowNotify, WorkflowRun, WorkflowTrigger } from '@/types/automation';

const SELECT = 'min-h-10 rounded-[14px] bg-night/60 px-3 py-2 text-sm text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const TRIGGERS: WorkflowTrigger[] = ['upload', 'message', 'daily', 'weekly', 'monthly'];
const NOTIFY: WorkflowNotify[] = ['whatsapp', 'email', 'both'];
const SCHEDULED: WorkflowTrigger[] = ['daily', 'weekly', 'monthly'];

const RUN_STATUS: Record<RunStatus, { ar: string; en: string; tone: 'success' | 'warning' | 'danger' }> = {
  completed: { ar: 'اكتمل', en: 'Done', tone: 'success' },
  pending_approval: { ar: 'ينتظر موافقتك', en: 'Waiting for approval', tone: 'warning' },
  approved: { ar: 'اعتُمد', en: 'Approved', tone: 'success' },
  rejected: { ar: 'رُفض', en: 'Rejected', tone: 'danger' },
  failed: { ar: 'تعذّر', en: 'Failed', tone: 'danger' },
};
const SOURCE: Record<WorkflowRun['source'], { ar: string; en: string }> = {
  manual: { ar: 'يدوي', en: 'By hand' },
  webhook: { ar: 'رابط الاستقبال', en: 'Webhook' },
  schedule: { ar: 'مجدول', en: 'Scheduled' },
};
const CHANNEL: Record<string, { ar: string; en: string }> = {
  email: { ar: 'البريد', en: 'Email' },
  whatsapp: { ar: 'واتساب', en: 'WhatsApp' },
  approver: { ar: 'المعتمِد', en: 'Approver' },
  webhook: { ar: 'رابطك (Webhook)', en: 'Your webhook' },
};
const CHANNEL_STATUS: Record<ChannelStatus, { ar: string; en: string }> = {
  sent: { ar: 'أُرسل', en: 'sent' },
  not_configured: { ar: 'غير مفعّل على الخادم', en: 'not set up on the server' },
  missing: { ar: 'لا يوجد عنوان في حسابك', en: 'no address on your account' },
  failed: { ar: 'تعذّر الإرسال', en: 'could not send' },
  not_in_plan: { ar: 'غير مشمول في باقتك', en: 'not in your plan' },
};

const STAMP = {
  ar: new Intl.DateTimeFormat('ar-AE-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dubai' }),
  en: new Intl.DateTimeFormat('en-AE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dubai' }),
};

/**
 * When a saved workflow starts, where its result goes, whether it is switched on, and its runs.
 * Scheduled workflows start at 08:00 UAE time; message and upload workflows start from their
 * webhook address. "Run now" works whether or not the workflow is switched on.
 */
export function WorkflowAutomation({ workflow, locale, onChange }: { workflow: SavedWorkflow; locale: string; onChange: (saved: SavedWorkflow) => void }) {
  const t = useT();
  const en = locale === 'en';
  const stamp = en ? STAMP.en : STAMP.ar;
  const [busy, setBusy] = useState<'save' | 'run' | null>(null);
  const [error, setError] = useState('');
  const [runs, setRuns] = useState<WorkflowRun[] | null>(null);
  const [input, setInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState('');

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    call<{ data: WorkflowRun[] }>(`/api/workflows/${workflow.id}/runs`)
      .then(result => setRuns(result.data))
      .catch(() => setRuns([]));
  }, [workflow.id]);

  async function save(change: Partial<Pick<SavedWorkflow, 'trigger' | 'notify' | 'active'>>) {
    setBusy('save');
    setError('');
    try {
      onChange(await call<SavedWorkflow>(`/api/workflows/${workflow.id}`, 'PUT', change));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(null);
    }
  }

  async function runNow() {
    setBusy('run');
    setError('');
    try {
      const result = await call<{ run: WorkflowRun; workflow: SavedWorkflow }>(
        `/api/workflows/${workflow.id}/run`,
        'POST',
        input.trim() ? { text: input.trim() } : {},
      );
      setRuns(current => [result.run, ...(current ?? [])].slice(0, 10));
      onChange(result.workflow);
      setInput('');
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(null);
    }
  }

  const hookUrl = workflow.webhook_token ? `${origin}/api/hooks/workflows/${workflow.webhook_token}` : '';
  const scheduled = SCHEDULED.includes(workflow.trigger);
  const skills = [...new Set(workflow.agents.flatMap(agent => agent.skills ?? []))];
  const last = runs?.[0];

  return (
    <div className="flex flex-col gap-3 rounded-2xl p-2 shadow-well sm:p-3">
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-mist">{t('متى يبدأ', 'When it starts')}</span>
          <select className={SELECT} value={workflow.trigger} disabled={busy !== null} onChange={event => save({ trigger: event.target.value as WorkflowTrigger })}>
            {TRIGGERS.map(id => <option key={id} value={id}>{triggerLabels(locale)[id]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-mist">{t('إبلاغك بالنتيجة', 'Tell you the result')}</span>
          <select className={SELECT} value={workflow.notify} disabled={busy !== null} onChange={event => save({ notify: event.target.value as WorkflowNotify })}>
            {NOTIFY.map(id => <option key={id} value={id}>{notifyLabels(locale)[id]}</option>)}
          </select>
        </label>
        <NeuroButton
          active={workflow.active}
          aria-pressed={workflow.active}
          className="min-h-10 px-3 text-xs"
          disabled={busy !== null}
          onClick={() => save({ active: !workflow.active })}
        >
          {busy === 'save' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
          {workflow.active ? t('مفعّل — أوقفه', 'On — turn off') : t('موقوف — فعّله', 'Off — turn on')}
        </NeuroButton>
      </div>

      <p className="text-xs leading-6 text-mist">
        {!workflow.active
          ? t('سير العمل موقوف: لا يعمل إلا بزر «شغّل الآن».', 'The workflow is off: it only runs when you press “Run now”.')
          : scheduled
            ? workflow.next_run_at
              ? t(`التشغيل التالي: ${stamp.format(new Date(workflow.next_run_at))} بتوقيت الإمارات.`, `Next run: ${stamp.format(new Date(workflow.next_run_at))} UAE time.`)
              : t('يُحسب موعد التشغيل التالي عند الحفظ.', 'The next run is set when you save.')
            : t('يبدأ عندما يصل طلب إلى رابط الاستقبال أدناه (من نموذج، أو قاعدة بريد، أو Zapier).', 'Starts when a request reaches the webhook address below (from a form, a mail rule or Zapier).')}
      </p>

      {workflow.active && hookUrl && (
        <div className="flex min-w-0 items-center gap-2">
          <code dir="ltr" className="min-w-0 flex-1 truncate rounded-xl bg-night/60 px-3 py-2 text-xs">{hookUrl}</code>
          <NeuroButton
            aria-label={t('انسخ رابط الاستقبال', 'Copy the webhook address')}
            className="h-9 w-9 px-0"
            onClick={() => {
              void navigator.clipboard?.writeText(hookUrl).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          </NeuroButton>
        </div>
      )}

      {skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label={t('مهارات الوكلاء', 'Agent skills')}>
          {skills.map(id => <NeuroPill key={id} className="text-[11px]">{skillName(id, locale)}</NeuroPill>)}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <NeuroTextarea
          rows={2}
          dir="auto"
          value={input}
          maxLength={20000}
          placeholder={t('اختياري: الصق نص الرسالة أو بيانات الفاتورة لهذا التشغيل', 'Optional: paste the message or invoice details for this run')}
          onChange={event => setInput(event.target.value)}
        />
        <div className="flex flex-wrap items-center gap-3">
          <NeuroButton tone="primary" className="min-h-9 px-3 py-1 text-xs" disabled={busy !== null} onClick={runNow}>
            {busy === 'run' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
            {busy === 'run' ? t('الوكلاء يعملون…', 'Agents at work…') : t('شغّل الآن', 'Run now')}
          </NeuroButton>
          <span className="text-xs text-mist">{t('كل تشغيل يستهلك من رصيد النموذج اللغوي.', 'Each run uses language-model credit.')}</span>
        </div>
      </div>

      <div role="alert" className="text-sm text-red-300">{error}</div>

      {last && (
        <details className="rounded-xl bg-night/40 p-2 text-sm sm:p-3">
          <summary className="flex cursor-pointer flex-wrap items-center gap-2">
            <NeuroPill tone={RUN_STATUS[last.status].tone}>{t(RUN_STATUS[last.status].ar, RUN_STATUS[last.status].en)}</NeuroPill>
            <span className="text-xs text-mist">{t('آخر تشغيل', 'Last run')} · {t(SOURCE[last.source].ar, SOURCE[last.source].en)} · {stamp.format(new Date(last.created_at))}</span>
            <span className="ms-auto text-xs text-mist tabular-nums">{t(`${runs?.length ?? 0} تشغيلات`, `${runs?.length ?? 0} runs`)}</span>
          </summary>
          {last.output && <div className="relative mt-3 max-h-[28rem] overflow-y-auto text-xs [&_p]:leading-6"><Markdown text={last.output} /></div>}
          {Object.keys(last.notified).length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mist">
              {Object.entries(last.notified).map(([channel, status]) => (
                <li key={channel}>
                  {t(CHANNEL[channel]?.ar ?? channel, CHANNEL[channel]?.en ?? channel)}: {status ? t(CHANNEL_STATUS[status].ar, CHANNEL_STATUS[status].en) : ''}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </div>
  );
}
