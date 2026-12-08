'use client';

import { useEffect, useState } from 'react';
import { Check, CreditCard, Loader2 } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { cn } from '@/lib/utils';
import { PlanUsage } from '@/components/account/PlanUsage';
import type { Account, PaymentRow, Plan } from '@/types/account';

const DAY = new Intl.DateTimeFormat('ar-AE-u-nu-latn', { dateStyle: 'long' });
const PRICE = new Intl.NumberFormat('ar-AE-u-nu-latn');
const MONEY = new Intl.NumberFormat('ar-AE-u-nu-latn', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => DAY.format(new Date(iso));

type Note = { ok: boolean; text: string };

/**
 * The account's plan and the list on sale. With online payment on, a plan is paid for a month
 * at a time on the provider's page and turns on when the payment is confirmed; otherwise the
 * account asks for a plan and an administrator turns it on.
 */
export function PlanPicker({ plans, initial, payments, locale }: { plans: Plan[]; initial: Account | null; payments: boolean; locale: string }) {
  const [account, setAccount] = useState(initial);
  const [busy, setBusy] = useState<number | 'cancel' | 'confirm' | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [history, setHistory] = useState<PaymentRow[]>([]);

  // Back from the payment page: confirm the payment with the server, then tidy the address.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const paid = Number(query.get('paid'));
    const canceled = query.get('pay') === 'canceled';
    if (query.has('paid') || query.has('pay')) window.history.replaceState(null, '', `${window.location.pathname}#plan`);
    if (canceled) setNote({ ok: false, text: 'أُلغي الدفع ولم يُخصم شيء.' });

    const loadHistory = () => call<{ data: PaymentRow[] }>('/api/account/payments').then(data => setHistory(data.data)).catch(() => undefined);
    if (!Number.isInteger(paid) || paid <= 0) {
      void loadHistory();
      return;
    }
    setBusy('confirm');
    call<PaymentRow>(`/api/account/payments/${paid}/confirm`, 'POST')
      .then(async payment => {
        if (payment.status === 'completed') {
          setNote({ ok: true, text: `تم الدفع. باقة ${payment.plan_name} مفعّلة${payment.paid_until ? ` حتى ${day(payment.paid_until)}` : ''}.` });
          setAccount(await call<Account>('/api/account'));
        } else if (payment.status === 'pending') {
          setNote({ ok: false, text: 'لم يصلنا تأكيد الدفع بعد. إن خُصم المبلغ تُفعّل الباقة خلال دقائق؛ حدّث الصفحة بعد قليل.' });
        } else {
          setNote({ ok: false, text: 'لم يكتمل الدفع ولم تُفعّل الباقة. جرّب مرة أخرى أو استخدم بطاقة أخرى.' });
        }
      })
      .catch(failure => setNote({ ok: false, text: messageOf(failure) }))
      .finally(() => {
        setBusy(null);
        void loadHistory();
      });
  }, []);

  async function pay(planId: number) {
    setBusy(planId);
    setNote(null);
    try {
      const { url } = await call<{ url: string }>('/api/account/checkout', 'POST', { plan_id: planId, locale });
      window.location.assign(url);
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
      setBusy(null);
    }
  }

  async function ask(planId: number | null) {
    setBusy(planId ?? 'cancel');
    setNote(null);
    try {
      setAccount(await call<Account>('/api/account/plan', 'PUT', { plan_id: planId }));
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  const current = account?.plan ?? null;
  const requested = payments ? null : (plans.find(plan => plan.id === account?.requested_plan_id) ?? null);

  return (
    <NeuroCard id="plan" className="flex scroll-mt-24 flex-col gap-4">
      <h2 className="text-lg font-semibold">الباقة</h2>
      <p className="text-sm leading-7 text-mist">
        {current && account?.paid_until
          ? account.plan_active
            ? `أنت على باقة ${current.name_ar}، مدفوعة حتى ${day(account.paid_until)}.`
            : `انتهت باقة ${current.name_ar} في ${day(account.paid_until)}. جدّدها أو اختر غيرها.`
          : payments
            ? 'لم تُفعّل باقة لحسابك بعد. اختر باقة وادفع عن شهر، فتُفعّل فور تأكيد الدفع.'
            : 'لم تُفعّل باقة لحسابك بعد. اختر باقة، وتُفعّلها الإدارة بعد تأكيد الدفع.'}
      </p>
      {account?.usage && <PlanUsage usage={account.usage} />}
      {busy === 'confirm' && (
        <p className="flex items-center gap-2 text-sm text-ink">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          نتأكد من الدفع…
        </p>
      )}
      <div role="status" className={cn('text-sm', note?.ok ? 'text-accent' : 'text-red-300')}>{note?.text ?? ''}</div>
      {requested && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-night/40 p-3 text-sm shadow-well">
          <span className="min-w-0 flex-1 text-ink">طلبت باقة {requested.name_ar}. تتواصل معك الإدارة لإتمام الدفع.</span>
          <NeuroButton onClick={() => ask(null)} disabled={busy !== null} className="min-h-8 px-3 py-1 text-xs">
            {busy === 'cancel' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            ألغِ الطلب
          </NeuroButton>
        </div>
      )}
      {plans.length === 0 && <p className="text-sm text-mist">تعذر تحميل الباقات الآن. حدّث الصفحة بعد قليل.</p>}
      <ul className="grid gap-3 sm:grid-cols-3">
        {plans.map(plan => {
          const mine = current?.id === plan.id && account?.plan_active;
          const asked = requested?.id === plan.id;
          return (
            <li key={plan.id} className={cn('flex min-w-0 flex-col gap-3 rounded-2xl p-4 shadow-raised-sm', plan.recommended && 'ring-1 ring-accent/50')}>
              <div className="flex items-center gap-2">
                <h3 className="me-auto font-semibold">{plan.name_ar}</h3>
                {mine ? <NeuroPill tone="success">باقتك</NeuroPill> : plan.recommended && <NeuroPill tone="info">الأنسب لأغلب الشركات</NeuroPill>}
              </div>
              <p className="text-sm text-mist">
                <span className="text-2xl font-semibold tabular-nums text-ink">{PRICE.format(plan.price_aed)}</span> درهم في الشهر
              </p>
              <ul className="flex flex-1 flex-col gap-1.5 text-xs leading-6 text-ink/85">
                {plan.features.map(feature => (
                  <li key={feature} className="flex gap-1.5">
                    <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <NeuroButton
                onClick={() => (payments ? pay(plan.id) : ask(plan.id))}
                disabled={busy !== null || asked}
                tone={plan.recommended && !asked ? 'primary' : 'default'}
              >
                {busy === plan.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : payments && <CreditCard className="h-4 w-4" aria-hidden />}
                {payments ? (mine ? 'جدّد لشهر آخر' : 'ادفع عن شهر') : asked ? 'أُرسل الطلب' : mine ? 'اطلب التجديد' : 'اطلب هذه الباقة'}
              </NeuroButton>
            </li>
          );
        })}
      </ul>
      <p className="text-xs leading-6 text-mist">
        الأسعار بالدرهم الإماراتي ولا تشمل ضريبة القيمة المضافة (5%)، وتُضاف عند الدفع.
        {payments && ' الدفع عن شهر واحد في كل مرة عبر صفحة Ziina الآمنة، ولا يُجدَّد تلقائياً ولا نحفظ بيانات بطاقتك.'}
      </p>
      {history.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">مدفوعاتك</h3>
          <ul className="flex flex-col gap-1.5 text-xs text-mist">
            {history.map(payment => (
              <li key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-night/40 px-3 py-2 shadow-well">
                <span className="text-ink">باقة {payment.plan_name}</span>
                {payment.paid_from && payment.paid_until && <span>من {day(payment.paid_from)} إلى {day(payment.paid_until)}</span>}
                {payment.test && <NeuroPill tone="warning">تجريبية</NeuroPill>}
                <span className="ms-auto tabular-nums text-ink">{MONEY.format(payment.total_fils / 100)} درهم</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </NeuroCard>
  );
}
