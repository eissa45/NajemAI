'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Loader2, PackageOpen, Pencil, Trash2 } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';
import { ws } from '@/lib/workspace/client';
import { readSeen, type OutputItem } from '@/components/workspace/OutputsBox';
import type { Paged, SavedWorkflow } from '@/types/account';
import { WorkflowAutomation } from './WorkflowAutomation';

const DATES = {
  ar: new Intl.DateTimeFormat('ar-AE-u-nu-latn', { dateStyle: 'medium' }),
  en: new Intl.DateTimeFormat('en-AE', { dateStyle: 'medium' }),
};
const ENGINE: Record<string, { ar: string; en: string }> = {
  ollama_local: { ar: 'قانوني · ذاكرة المنشأة', en: 'Legal · organisation memory' },
  cloud: { ar: 'سحابي', en: 'Cloud' },
};

type Draft = { id: number; name: string; prompt: string; threshold: string };

/** The account's saved automations: rename, rewrite, change the approval limit, schedule, run, or delete. */
export function SavedWorkflows({ locale }: { locale: string }) {
  const t = useT();
  const DATE = locale === 'en' ? DATES.en : DATES.ar;
  const engineName = (engine: string) => {
    const label = ENGINE[engine];
    return label ? t(label.ar, label.en) : engine;
  };
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Paged<SavedWorkflow> | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (target: number) =>
      call<Paged<SavedWorkflow>>(`/api/workflows?page=${target}`)
        .then(data => {
          setResult(data);
          setError('');
        })
        .catch(failure => setError(messageOf(failure))),
    [],
  );

  useEffect(() => {
    void load(page);
  }, [load, page]);

  // Results the automations produced since the outputs box was last opened (first page is enough for a badge).
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    const seen = readSeen();
    ws<{ data: OutputItem[]; total: number }>('outputs')
      .then(box => setFresh(seen ? box.data.filter(item => item.created_at && new Date(item.created_at).getTime() > seen).length : box.total))
      .catch(() => setFresh(0));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const threshold = Number(draft.threshold);
    if (draft.prompt.trim().length < 3 || !Number.isInteger(threshold) || threshold < 0) {
      setError(t('اكتب وصفاً واضحاً لسير العمل، وحد الاعتماد رقماً صحيحاً بالدرهم.', 'Write a clear description of the workflow, and set the approval limit as a whole number in AED.'));
      return;
    }
    setBusy(true);
    try {
      const saved = await call<SavedWorkflow>(`/api/workflows/${draft.id}`, 'PUT', {
        name: draft.name.trim() || null,
        prompt: draft.prompt.trim(),
        threshold_aed: threshold,
      });
      replace(saved);
      setDraft(null);
      setError('');
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  const replace = (saved: SavedWorkflow) =>
    setResult(current => current && { ...current, data: current.data.map(row => (row.id === saved.id ? saved : row)) });

  async function remove(id: number) {
    setBusy(true);
    try {
      await call(`/api/workflows/${id}`, 'DELETE');
      setRemoving(null);
      // The last row of a page going away moves back a page.
      if (result && result.data.length === 1 && page > 1) setPage(page - 1);
      else await load(page);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <NeuroCard id="workflows" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">{t('سير العمل المحفوظ', 'Saved workflows')}</h2>
        {result && <NeuroPill className="tabular-nums">{result.total}</NeuroPill>}
        <Link
          href={`/${locale}/outputs`}
          className="ms-auto inline-flex min-h-10 items-center gap-2 rounded-[14px] px-3.5 text-sm font-semibold text-accent shadow-raised-sm transition-shadow hover:shadow-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <PackageOpen className="h-4 w-4" aria-hidden />
          {t('صندوق المخرجات', 'Outputs box')}
          {fresh > 0 && (
            <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-xs leading-5 text-white tabular-nums" aria-label={t(`${fresh} نتيجة جديدة`, `${fresh} new results`)}>
              {fresh > 19 ? '20+' : fresh}
            </span>
          )}
        </Link>
      </div>
      <div role="alert" className="text-sm text-red-300">{error}</div>
      {!result && !error && <p className="py-4 text-center text-sm text-mist">{t('جارٍ التحميل…', 'Loading…')}</p>}
      {result?.total === 0 && (
        <p className="text-sm leading-7 text-mist">
          {t('لم تحفظ أي سير عمل بعد.', 'You haven’t saved any workflows yet.')}{' '}
          <a href={`/${locale}/workflow`} className="text-accent underline underline-offset-4 hover:no-underline">{t('أنشئ أول أتمتة', 'Create your first automation')}</a>.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {result?.data.map(workflow =>
          draft?.id === workflow.id ? (
            <li key={workflow.id} className="rounded-2xl p-4 shadow-raised-sm">
              <form onSubmit={save} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-semibold">{t('الاسم', 'Name')}</span>
                  <NeuroInput value={draft.name} maxLength={120} placeholder={t('مثال: تدقيق فواتير الموردين', 'e.g. Supplier invoice checks')} onChange={event => setDraft({ ...draft, name: event.target.value })} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-semibold">{t('وصف سير العمل', 'Workflow description')}</span>
                  <NeuroTextarea rows={3} dir="auto" value={draft.prompt} maxLength={4000} onChange={event => setDraft({ ...draft, prompt: event.target.value })} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm sm:max-w-xs">
                  <span className="font-semibold">{t('حد الاعتماد التلقائي بالدرهم', 'Auto-approval limit (AED)')}</span>
                  <NeuroInput dir="ltr" inputMode="numeric" value={draft.threshold} onChange={event => setDraft({ ...draft, threshold: event.target.value.replace(/\D/g, '') })} className="text-start tabular-nums" />
                </label>
                <p className="text-xs leading-6 text-mist">
                  {t(
                    'اكتب 0 ليعمل المسار بدون سقف، فلا ينتظر شيء موافقة. عند تغيير الوصف أو الحد يعيد نجم اختيار الوكلاء وبناء الخطوات.',
                    'Enter 0 to run the workflow with no cap, so nothing waits for approval. When you change the description or the limit, Najem picks the agents and builds the steps again.',
                  )}
                </p>
                <div className="flex flex-wrap gap-3">
                  <NeuroButton type="submit" tone="primary" disabled={busy}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    {t('احفظ التعديل', 'Save changes')}
                  </NeuroButton>
                  <NeuroButton onClick={() => setDraft(null)} disabled={busy}>{t('إلغاء', 'Cancel')}</NeuroButton>
                </div>
              </form>
            </li>
          ) : (
            <li key={workflow.id} className="flex min-w-0 flex-col gap-2 rounded-2xl p-3 shadow-raised-sm sm:p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-mist">
                <span className="min-w-0 truncate text-sm font-semibold text-ink">{workflow.name ?? t(`سير عمل #${workflow.id}`, `Workflow #${workflow.id}`)}</span>
                <NeuroPill tone={workflow.engine === 'ollama_local' ? 'sovereign' : 'info'}>{engineName(workflow.engine)}</NeuroPill>
                <span className="ms-auto">{workflow.created_at ? DATE.format(new Date(workflow.created_at)) : ''}</span>
              </div>
              <p className="line-clamp-2 text-sm leading-7" dir="auto">{workflow.prompt}</p>
              <p className="truncate text-xs text-mist">{workflow.agents.map(agent => (locale === 'en' ? agent.name_en ?? agent.name_ar : agent.name_ar)).join(t('، ', ', '))}</p>
              {/* An API from before automations sends no trigger: leave the controls out until it is updated. */}
              {typeof workflow.trigger === 'string' && <WorkflowAutomation workflow={workflow} locale={locale} onChange={replace} />}
              {removing === workflow.id ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm text-ink">{t('يُحذف سير العمل نهائياً ولا يمكن استرجاعه.', 'The workflow is deleted for good and cannot be recovered.')}</span>
                  <NeuroButton onClick={() => remove(workflow.id)} disabled={busy}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    {t('احذف سير العمل', 'Delete workflow')}
                  </NeuroButton>
                  <NeuroButton onClick={() => setRemoving(null)} disabled={busy}>{t('إلغاء', 'Cancel')}</NeuroButton>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <NeuroButton
                    className="min-h-9 px-3 py-1 text-xs"
                    onClick={() => {
                      setRemoving(null);
                      setError('');
                      setDraft({ id: workflow.id, name: workflow.name ?? '', prompt: workflow.prompt, threshold: String(workflow.threshold_aed) });
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    {t('عدّل', 'Edit')}
                  </NeuroButton>
                  <NeuroButton className="min-h-9 px-3 py-1 text-xs" onClick={() => { setDraft(null); setRemoving(workflow.id); }}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    {t('احذف', 'Delete')}
                  </NeuroButton>
                </div>
              )}
            </li>
          ),
        )}
      </ul>
      {result && result.last_page > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm text-mist">
          <NeuroButton aria-label={t('الصفحة السابقة', 'Previous page')} className="h-9 w-9 px-0" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            <ChevronRight className="h-4 w-4 ltr:rotate-180" />
          </NeuroButton>
          <span className="tabular-nums">{t(`${result.page} من ${result.last_page}`, `${result.page} of ${result.last_page}`)}</span>
          <NeuroButton aria-label={t('الصفحة التالية', 'Next page')} className="h-9 w-9 px-0" disabled={page >= result.last_page} onClick={() => setPage(page + 1)}>
            <ChevronLeft className="h-4 w-4 ltr:rotate-180" />
          </NeuroButton>
        </div>
      )}
    </NeuroCard>
  );
}
