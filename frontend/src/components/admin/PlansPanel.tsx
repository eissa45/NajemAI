'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { PaymentGateway } from '@/components/admin/PaymentGateway';
import { call, messageOf } from '@/lib/api/call';
import type { AccountRow, Paged, PaymentRow, Plan } from '@/types/account';

const SELECT = 'min-h-10 rounded-[14px] bg-night/60 px-3 py-2 text-sm text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/** A month from today, as the date input wants it. */
function nextMonth(): string {
  const day = new Date();
  day.setMonth(day.getMonth() + 1);
  return day.toISOString().slice(0, 10);
}

/** Plans and payments: set each plan's price, and record which account has paid for which plan and until when. */
export function PlansPanel() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [accounts, setAccounts] = useState<Paged<AccountRow> | null>(null);
  const [page, setPage] = useState(1);
  const [edits, setEdits] = useState<Record<number, { plan: string; until: string }>>({});
  const [payments, setPayments] = useState<Paged<PaymentRow> | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    call<{ plans: Plan[] }>('/api/admin/plans')
      .then(data => {
        setPlans(data.plans);
        setPrices(Object.fromEntries(data.plans.map(plan => [plan.id, String(plan.price_aed)])));
      })
      .catch(failure => setError(messageOf(failure)));
  }, []);

  useEffect(() => {
    call<Paged<PaymentRow>>('/api/admin/payments').then(setPayments).catch(() => undefined);
  }, []);

  const loadAccounts = useCallback(
    (target: number) =>
      call<Paged<AccountRow>>(`/api/admin/accounts?page=${target}`)
        .then(data => {
          setAccounts(data);
          setEdits({});
        })
        .catch(failure => setError(messageOf(failure))),
    [],
  );

  useEffect(() => {
    void loadAccounts(page);
  }, [loadAccounts, page]);

  async function savePlan(plan: Plan, change: { price_aed?: number; active?: boolean }) {
    setBusy(`plan-${plan.id}`);
    try {
      const saved = await call<Plan>(`/api/admin/plans/${plan.id}`, 'PUT', change);
      setPlans(current => current && current.map(row => (row.id === saved.id ? saved : row)));
      toast.success(change.active === undefined ? 'حُفظ السعر.' : saved.active ? 'عُرضت الباقة للبيع.' : 'أُوقف بيع الباقة.');
    } catch (failure) {
      toast.error(messageOf(failure));
    } finally {
      setBusy('');
    }
  }

  async function saveAccount(row: AccountRow, planId: number | null, until: string | null) {
    setBusy(`account-${row.id}`);
    try {
      await call(`/api/admin/accounts/${row.id}`, 'PUT', { plan_id: planId, paid_until: planId ? until : null });
      toast.success(planId ? 'سُجّل الدفع وفُعّلت الباقة.' : 'أُلغيت باقة الحساب.');
      await loadAccounts(page);
    } catch (failure) {
      toast.error(messageOf(failure));
    } finally {
      setBusy('');
    }
  }

  return (
    <NeuroCard className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-semibold">الباقات والمدفوعات</h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          حدّد سعر كل باقة. الدفع عبر Ziina يفعّل الباقة تلقائياً، ولك أن تسجّل يدوياً دفعة وصلتك بطريقة أخرى.
        </p>
      </div>
      <div role="alert" className="text-sm text-red-300">{error}</div>

      <PaymentGateway />

      <ul className="grid gap-3 md:grid-cols-3">
        {plans?.map(plan => {
          const price = Number(prices[plan.id]);
          return (
            <li key={plan.id} className="flex min-w-0 flex-col gap-3 rounded-2xl p-4 shadow-raised-sm">
              <div className="flex items-center gap-2">
                <h3 className="me-auto font-semibold">{plan.name_ar}</h3>
                <NeuroPill tone={plan.active ? 'success' : 'neutral'}>{plan.active ? 'معروضة' : 'موقوفة'}</NeuroPill>
              </div>
              <p className="truncate text-xs text-mist">{plan.audience_ar}</p>
              <label className="flex flex-col gap-1.5 text-sm">
                <span>السعر الشهري بالدرهم</span>
                <NeuroInput
                  dir="ltr"
                  inputMode="numeric"
                  value={prices[plan.id] ?? ''}
                  onChange={event => setPrices(current => ({ ...current, [plan.id]: event.target.value.replace(/\D/g, '') }))}
                  className="text-start tabular-nums"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <NeuroButton
                  className="min-h-9 px-3 py-1 text-xs"
                  disabled={busy !== '' || !Number.isInteger(price) || price === plan.price_aed}
                  onClick={() => savePlan(plan, { price_aed: price })}
                >
                  {busy === `plan-${plan.id}` && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                  احفظ السعر
                </NeuroButton>
                <NeuroButton className="min-h-9 px-3 py-1 text-xs" disabled={busy !== ''} onClick={() => savePlan(plan, { active: !plan.active })}>
                  {plan.active ? 'أوقف البيع' : 'اعرضها للبيع'}
                </NeuroButton>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h3 className="me-auto text-base font-semibold">اشتراكات الحسابات</h3>
          {accounts && <NeuroPill className="tabular-nums">{accounts.total}</NeuroPill>}
        </div>
        <ul className="flex flex-col gap-3">
          {accounts?.data.map(row => {
            const edit = edits[row.id] ?? {
              plan: String(row.requested_plan_id ?? row.plan_id ?? ''),
              until: row.paid_until && !row.requested_plan_id ? row.paid_until : nextMonth(),
            };
            const set = (change: Partial<typeof edit>) => setEdits(current => ({ ...current, [row.id]: { ...edit, ...change } }));
            return (
              <li key={row.id} className="flex min-w-0 flex-col gap-3 rounded-2xl p-4 shadow-raised-sm lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{row.name}</p>
                  <p className="truncate text-xs text-mist" dir="ltr">{row.email}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-mist">
                    {row.plan_name ? <span>{row.plan_name} حتى <bdi className="tabular-nums">{row.paid_until}</bdi></span> : <span>بلا باقة</span>}
                    {row.requested_plan_name && <NeuroPill tone="warning">طلب باقة {row.requested_plan_name}</NeuroPill>}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label={`باقة ${row.name}`} className={SELECT} value={edit.plan} onChange={event => set({ plan: event.target.value })}>
                    <option value="">بلا باقة</option>
                    {plans?.map(plan => <option key={plan.id} value={plan.id}>{plan.name_ar}</option>)}
                  </select>
                  <input
                    type="date"
                    aria-label={`مدفوعة حتى، ${row.name}`}
                    className={SELECT}
                    value={edit.until}
                    disabled={!edit.plan}
                    onChange={event => set({ until: event.target.value })}
                  />
                  <NeuroButton
                    tone={row.requested_plan_id ? 'primary' : 'default'}
                    disabled={busy !== '' || (edit.plan !== '' && !edit.until)}
                    onClick={() => saveAccount(row, edit.plan ? Number(edit.plan) : null, edit.until)}
                  >
                    {busy === `account-${row.id}` && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    {edit.plan ? 'سجّل الدفع' : 'ألغِ الباقة'}
                  </NeuroButton>
                </div>
              </li>
            );
          })}
        </ul>
        {accounts && accounts.last_page > 1 && (
          <div className="flex items-center justify-center gap-3 text-sm text-mist">
            <NeuroButton aria-label="الصفحة السابقة" className="h-9 w-9 px-0" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              <ChevronRight className="h-4 w-4" />
            </NeuroButton>
            <span className="tabular-nums">{accounts.page} من {accounts.last_page}</span>
            <NeuroButton aria-label="الصفحة التالية" className="h-9 w-9 px-0" disabled={page >= accounts.last_page} onClick={() => setPage(page + 1)}>
              <ChevronLeft className="h-4 w-4" />
            </NeuroButton>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h3 className="me-auto text-base font-semibold">آخر المدفوعات الإلكترونية</h3>
          {payments && <NeuroPill className="tabular-nums">{payments.total}</NeuroPill>}
        </div>
        {payments?.total === 0 && <p className="text-sm text-mist">لم تصل أي دفعة إلكترونية بعد.</p>}
        <ul className="flex flex-col gap-2 text-sm">
          {payments?.data.map(payment => (
            <li key={payment.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-4 py-3 shadow-raised-sm">
              <span className="min-w-0 truncate font-semibold text-ink">{payment.user_name}</span>
              <span className="min-w-0 truncate text-xs text-mist" dir="ltr">{payment.user_email}</span>
              <span className="text-xs text-mist">باقة {payment.plan_name} حتى <bdi className="tabular-nums">{payment.paid_until}</bdi></span>
              {payment.test && <NeuroPill tone="warning">تجريبية</NeuroPill>}
              <span className="ms-auto tabular-nums text-ink">{(payment.total_fils / 100).toFixed(2)} درهم</span>
            </li>
          ))}
        </ul>
      </div>
    </NeuroCard>
  );
}
