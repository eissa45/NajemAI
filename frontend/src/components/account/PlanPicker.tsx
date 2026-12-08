'use client';

import { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { cn } from '@/lib/utils';
import type { Account, Plan } from '@/types/account';

const DAY = new Intl.DateTimeFormat('ar-AE-u-nu-latn', { dateStyle: 'long' });
const PRICE = new Intl.NumberFormat('ar-AE-u-nu-latn');

/** The account's plan, and the list it can ask for. An administrator turns a plan on after payment. */
export function PlanPicker({ plans, initial }: { plans: Plan[]; initial: Account | null }) {
  const [account, setAccount] = useState(initial);
  const [busy, setBusy] = useState<number | 'cancel' | null>(null);
  const [error, setError] = useState('');

  async function ask(planId: number | null) {
    setBusy(planId ?? 'cancel');
    setError('');
    try {
      setAccount(await call<Account>('/api/account/plan', 'PUT', { plan_id: planId }));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(null);
    }
  }

  const current = account?.plan ?? null;
  const requested = plans.find(plan => plan.id === account?.requested_plan_id) ?? null;

  return (
    <NeuroCard id="plan" className="flex scroll-mt-24 flex-col gap-4">
      <h2 className="text-lg font-semibold">الباقة</h2>
      <p className="text-sm leading-7 text-mist">
        {current && account?.paid_until
          ? account.plan_active
            ? `أنت على باقة ${current.name_ar}، مدفوعة حتى ${DAY.format(new Date(account.paid_until))}.`
            : `انتهت باقة ${current.name_ar} في ${DAY.format(new Date(account.paid_until))}. اطلب تجديدها أو اختر غيرها.`
          : 'لم تُفعّل باقة لحسابك بعد. اختر باقة، وتُفعّلها الإدارة بعد تأكيد الدفع.'}
      </p>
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
              <NeuroButton onClick={() => ask(plan.id)} disabled={busy !== null || asked} tone={plan.recommended && !asked ? 'primary' : 'default'}>
                {busy === plan.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {asked ? 'أُرسل الطلب' : mine ? 'اطلب التجديد' : 'اطلب هذه الباقة'}
              </NeuroButton>
            </li>
          );
        })}
      </ul>
      <p className="text-xs leading-6 text-mist">الأسعار بالدرهم الإماراتي ولا تشمل ضريبة القيمة المضافة (5%).</p>
      <div role="alert" className="text-sm text-red-300">{error}</div>
    </NeuroCard>
  );
}
