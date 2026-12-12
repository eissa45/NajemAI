'use client';

import { useEffect, useState } from 'react';
import { CalendarClock, Loader2, Send } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

type State = { enabled: boolean; email: string; last_sent_at: string | null; sent_to?: string };
type Note = { ok: boolean; text: string } | null;

/**
 * Account → the weekly email report: every Monday morning, last week's sales from Foodics,
 * purchases and input VAT, the suppliers paid most, and the week's VAT position as an estimate.
 */
export function WeeklyReport() {
  const t = useT();
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    call<State>('/api/account/weekly-report')
      .then(setState)
      .catch(failure => setNote({ ok: false, text: messageOf(failure) }));
  }, []);

  async function toggle() {
    if (!state) return;
    setBusy('toggle');
    setNote(null);
    try {
      const next = await call<State>('/api/account/weekly-report', 'PUT', { enabled: !state.enabled });
      setState(next);
      setNote({ ok: true, text: next.enabled
        ? t('فُعّل التقرير الأسبوعي. يصلك كل يوم اثنين صباحاً.', 'The weekly report is on. It arrives every Monday morning.')
        : t('أُوقف التقرير الأسبوعي.', 'The weekly report is off.') });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function sendNow() {
    setBusy('send');
    setNote(null);
    try {
      const next = await call<State>('/api/account/weekly-report/send', 'POST');
      setState(next);
      setNote({ ok: true, text: t(`أُرسل تقرير الأسبوع الماضي إلى ${next.sent_to ?? next.email}.`, `Last week’s report was sent to ${next.sent_to ?? next.email}.`) });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <NeuroCard id="weekly-report" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <CalendarClock className="h-5 w-5 text-accent" aria-hidden />
          {t('التقرير الأسبوعي بالبريد', 'Weekly email report')}
          {state?.enabled && <NeuroPill tone="success">{t('مفعّل', 'On')}</NeuroPill>}
        </h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'كل يوم اثنين صباحاً يصلك ملخص الأسبوع الماضي: المبيعات (من Foodics أو من إقفال اليوم) مقارنةً بالأسبوع الذي قبله، والمشتريات وضريبة المدخلات، وأعلى الموردين، والفواتير التي تنتظر الاعتماد، وتقدير ضريبة القيمة المضافة للأسبوع.',
            'Every Monday morning you get last week in brief: sales (from Foodics or your daily closings) against the week before, purchases and input VAT, the suppliers paid most, invoices awaiting approval, and an estimate of the week’s VAT.',
          )}
        </p>
        {state && <p className="mt-1 text-xs text-mist">{t(`يُرسل إلى ${state.email}`, `Sent to ${state.email}`)}</p>}
      </div>

      {state && (
        <div className="flex flex-wrap items-center gap-2">
          <NeuroButton tone={state.enabled ? 'default' : 'primary'} onClick={toggle} disabled={busy !== null}>
            {busy === 'toggle' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {state.enabled ? t('أوقف التقرير', 'Turn off') : t('فعّل التقرير', 'Turn on')}
          </NeuroButton>
          <NeuroButton onClick={sendNow} disabled={busy !== null}>
            {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            {t('أرسل لي تقرير الأسبوع الماضي الآن', 'Send me last week’s report now')}
          </NeuroButton>
        </div>
      )}

      <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
    </NeuroCard>
  );
}
