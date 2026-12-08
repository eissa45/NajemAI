'use client';

import { useEffect, useState } from 'react';
import { CreditCard, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { Pulse } from '@/components/ui/Pulse';
import { call, messageOf } from '@/lib/api/call';

type Gateway = { configured: boolean; source: 'admin' | 'env' | 'none'; last4: string | null; updated_by: string | null; test: boolean; webhook: boolean };

/**
 * The Ziina payment gateway: paste the API token to turn online payment on. The token goes to
 * the server, is checked with Ziina, stored encrypted and never shown again.
 */
export function PaymentGateway() {
  const [gateway, setGateway] = useState<Gateway | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'save' | 'mode' | 'remove' | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    call<Gateway>('/api/admin/payment-gateway').then(setGateway).catch(failure => toast.error(messageOf(failure)));
  }, []);

  async function send(kind: 'save' | 'mode' | 'remove', method: 'PUT' | 'DELETE', body?: unknown, done?: string) {
    setBusy(kind);
    try {
      setGateway(await call<Gateway>('/api/admin/payment-gateway', method, body));
      setToken('');
      setConfirming(false);
      if (done) toast.success(done);
    } catch (failure) {
      toast.error(messageOf(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl p-4 shadow-raised-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-accent shadow-well">
          <CreditCard className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold">بوابة الدفع <span dir="ltr">Ziina</span></h3>
          <p className="flex items-center gap-2 text-xs text-mist">
            {gateway?.configured
              ? <Pulse className="bg-company-real_estate text-company-real_estate" />
              : <span className="h-2 w-2 shrink-0 rounded-full bg-mist/40" aria-hidden />}
            {!gateway ? 'جارٍ التحميل…' : gateway.configured ? 'مفعّلة: المستخدمون يدفعون من الإعدادات' : 'غير مفعّلة: الباقات تُطلب وتُفعَّل يدوياً'}
            {gateway?.last4 && <span dir="ltr">••••{gateway.last4}</span>}
          </p>
        </div>
        {gateway?.configured && <NeuroPill tone={gateway.test ? 'warning' : 'success'}>{gateway.test ? 'وضع التجربة' : 'دفع حقيقي'}</NeuroPill>}
      </div>

      <form
        className="flex min-w-0 flex-wrap items-center gap-2"
        onSubmit={event => {
          event.preventDefault();
          if (token.trim()) void send('save', 'PUT', { token: token.trim() }, 'قبلت Ziina المفتاح وفُعّل الدفع.');
        }}
      >
        <label htmlFor="ziina-token" className="sr-only">مفتاح API من Ziina</label>
        <NeuroInput
          id="ziina-token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          dir="ltr"
          placeholder={gateway?.configured ? 'الصق مفتاحاً جديداً للاستبدال' : 'الصق مفتاح API من Ziina'}
          value={token}
          onChange={event => setToken(event.target.value)}
          className="min-w-0 flex-1 basis-64"
        />
        <NeuroButton type="submit" tone="primary" disabled={busy !== null || !token.trim()}>
          {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          حفظ
        </NeuroButton>
        {gateway?.source === 'admin' && !confirming && (
          <NeuroButton disabled={busy !== null} onClick={() => setConfirming(true)} title="إزالة المفتاح">
            <Trash2 className="h-4 w-4" aria-hidden />
            <span className="sr-only">إزالة مفتاح Ziina</span>
          </NeuroButton>
        )}
      </form>

      {confirming && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-ink">يتوقف الدفع الإلكتروني حتى تضيف مفتاحاً جديداً.</span>
          <NeuroButton disabled={busy !== null} onClick={() => send('remove', 'DELETE', undefined, 'أُزيل المفتاح وأُوقف الدفع الإلكتروني.')}>
            {busy === 'remove' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            أزل المفتاح
          </NeuroButton>
          <NeuroButton disabled={busy !== null} onClick={() => setConfirming(false)}>إلغاء</NeuroButton>
        </div>
      )}

      {gateway?.configured && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="min-w-0 flex-1 leading-7 text-mist">
            {gateway.test
              ? 'في وضع التجربة لا يُخصم مال: جرّب الدفع ببطاقات Ziina التجريبية، ثم انتقل إلى الدفع الحقيقي.'
              : 'الدفع الحقيقي يعمل: كل دفعة ناجحة تُفعّل الباقة شهراً وتظهر في القائمة أدناه.'}
          </span>
          <NeuroButton
            disabled={busy !== null}
            onClick={() => send('mode', 'PUT', { test: !gateway.test }, gateway.test ? 'بدأ الدفع الحقيقي.' : 'عاد وضع التجربة.')}
          >
            {busy === 'mode' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {gateway.test ? 'ابدأ الدفع الحقيقي' : 'عُد إلى وضع التجربة'}
          </NeuroButton>
        </div>
      )}

      <p className="text-xs leading-6 text-mist">
        يُحفظ المفتاح مشفّراً على الخادم ولا يظهر مرة أخرى. عند الحفظ يُسجَّل عنوان إشعارات الدفع لهذا الموقع في حساب Ziina
        ويحلّ محل أي عنوان إشعارات سابق فيه. Ziina تحصّل دفعة واحدة في كل مرة، فلا تجديد تلقائي.
      </p>
    </div>
  );
}
