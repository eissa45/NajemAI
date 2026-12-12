'use client';

import { useEffect, useState } from 'react';
import { Loader2, Store, Unplug } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

type State = {
  configured: boolean;
  connected: boolean;
  business_name: string | null;
  synced_through: string | null;
  sync_error: string | null;
  connected_at: string | null;
};
type Note = { ok: boolean; text: string } | null;

/**
 * Account → Foodics: link the point of sale, and Najem reads its closed orders as sales and
 * output VAT, so a question about a period's sales or VAT return is answered from real figures.
 * Najem only reads; it never changes anything in Foodics.
 */
export function FoodicsConnect({ locale }: { locale: string }) {
  const t = useT();
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('foodics');
    if (result) {
      setNote(result === 'connected'
        ? { ok: true, text: t('رُبط Foodics. يقرأ نجم مبيعات الأشهر الثلاثة الماضية الآن، وقد يستغرق ذلك دقائق.', 'Foodics is linked. Najem is reading the last three months of sales now; this can take a few minutes.') }
        : result === 'cancelled'
          ? { ok: false, text: t('أُلغي الربط من صفحة Foodics.', 'The link was cancelled on the Foodics page.') }
          : { ok: false, text: t('تعذّر إكمال الربط مع Foodics. حاول مرة أخرى.', 'The Foodics link could not be completed. Please try again.') });
    }
    call<State>('/api/account/connect/foodics')
      .then(setState)
      .catch(failure => setNote({ ok: false, text: messageOf(failure) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function connect() {
    setBusy('connect');
    setNote(null);
    try {
      const { url } = await call<{ url: string }>('/api/account/connect/foodics/start', 'POST', { locale });
      window.location.assign(url);
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
      setBusy(null);
    }
  }

  async function disconnect() {
    if (!window.confirm(t('فصل Foodics؟ سيحذف نجم المبيعات التي قرأها منه. لسحب الصلاحية نهائياً احذف نجم من التطبيقات في حسابك على Foodics.', 'Disconnect Foodics? Najem deletes the sales it read. To withdraw the permission fully, remove Najem from the apps in your Foodics console.'))) return;
    setBusy('disconnect');
    try {
      setState(await call<State>('/api/account/connect/foodics', 'DELETE'));
      setNote({ ok: true, text: t('فُصل Foodics وحُذفت المبيعات المقروءة منه.', 'Foodics is disconnected and the sales read from it are deleted.') });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <NeuroCard id="foodics" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Store className="h-5 w-5 text-accent" aria-hidden />
          {t('الربط مع Foodics', 'Foodics')}
          {state?.connected && <NeuroPill tone="success">{t('مربوط', 'Linked')}</NeuroPill>}
        </h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'اربط نظام نقاط البيع Foodics، فيقرأ نجم الطلبات المغلقة يومياً: المبيعات قبل الضريبة وضريبة المخرجات والإجمالي. اسأل نجم بوت عن مبيعات أي فترة، ومع فواتير الموردين يكتمل إقرار ضريبة القيمة المضافة. نجم يقرأ فقط، ولا يغيّر شيئاً في Foodics.',
            'Link your Foodics point of sale and Najem reads closed orders every day: sales before VAT, output VAT and the total. Ask Najem Bot about any period’s sales; with supplier invoices, the VAT return is complete. Najem only reads; it changes nothing in Foodics.',
          )}
        </p>
      </div>

      {state && !state.configured && (
        <p className="text-sm leading-7 text-mist">{t('ربط Foodics غير مفعّل على الخادم بعد.', 'The Foodics link is not switched on on the server yet.')}</p>
      )}

      {state?.configured && !state.connected && (
        <div className="flex flex-wrap items-center gap-2">
          <NeuroButton tone="primary" onClick={connect} disabled={busy !== null}>
            {busy === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Store className="h-4 w-4" aria-hidden />}
            {t('اربط Foodics', 'Link Foodics')}
          </NeuroButton>
          <span className="text-xs text-mist">{t('ستنتقل إلى صفحة Foodics لتوافق ثم تعود هنا.', 'You go to Foodics to approve, then come back here.')}</span>
        </div>
      )}

      {state?.connected && (
        <div className="flex flex-col gap-2 text-sm">
          {state.business_name && <p>{t('المنشأة:', 'Business:')} <span className="font-medium">{state.business_name}</span></p>}
          <p className="text-mist">
            {state.synced_through
              ? t(`المبيعات مقروءة حتى ${state.synced_through}.`, `Sales are read through ${state.synced_through}.`)
              : t('يقرأ نجم المبيعات الآن.', 'Najem is reading the sales now.')}
          </p>
          {state.sync_error && <p role="alert" className="text-amber-300">{state.sync_error}</p>}
          <div>
            <NeuroButton onClick={disconnect} disabled={busy !== null}>
              {busy === 'disconnect' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Unplug className="h-4 w-4" aria-hidden />}
              {t('افصل', 'Disconnect')}
            </NeuroButton>
          </div>
        </div>
      )}

      <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
    </NeuroCard>
  );
}
