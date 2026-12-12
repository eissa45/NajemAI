'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Loader2, PieChart } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

type Row = { branch_id: number; name: string; sales: number; cogs: number; percent: number | null; over: boolean };
type Supplier = { name: string; net: number; invoices: number; counted: boolean };
type Invoice = { reference: string; supplier: string; date: string | null; net: number };
type State = {
  from: string; to: string; sales_source: string | null; sales: number; cogs: number; percent: number | null; target: number | null; over: boolean;
  missing_sales_days: number; branches: Row[]; unassigned_cogs: number; excluded: number;
  suppliers: Supplier[]; invoices_without_branch: Invoice[]; is_holder: boolean; branch_options: { id: number; name: string }[];
};
type Note = { ok: boolean; text: string } | null;
type Period = 'last-week' | 'this-week' | 'this-month' | 'last-month';

const aed = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (value: number | null) => (value === null ? '—' : `${value.toFixed(1)}%`);

/** Calendar dates in UAE time for a preset period (weeks run Monday to Sunday). */
function range(period: Period): { from: string; to: string } {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dubai' }));
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  if (period === 'this-week') return { from: day(monday), to: day(now) };
  if (period === 'last-week') {
    const start = new Date(monday);
    start.setDate(monday.getDate() - 7);
    const end = new Date(monday);
    end.setDate(monday.getDate() - 1);
    return { from: day(start), to: day(end) };
  }
  if (period === 'this-month') return { from: day(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(now) };
  return { from: day(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: day(new Date(now.getFullYear(), now.getMonth(), 0)) };
}

/**
 * «تكلفة الطعام»: posted purchases before VAT as a share of sales before VAT, for the account and
 * per branch. The holder chooses which suppliers count and sets the branch of invoices without one.
 */
export function FoodCost({ refresh = 0 }: { refresh?: number }) {
  const t = useT();
  const [period, setPeriod] = useState<Period>('last-week');
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [target, setTarget] = useState('');

  const load = useCallback(async () => {
    const { from, to } = range(period);
    try {
      setState(await call<State>(`/api/account/food-cost?from=${from}&to=${to}`));
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    }
  }, [period]);

  useEffect(() => { load(); }, [load, refresh]);
  useEffect(() => { setTarget(state?.target == null ? '' : String(state.target)); }, [state?.target]);

  function saveTarget(event: FormEvent) {
    event.preventDefault();
    const raw = target.replace(/[%\s]/g, '');
    const value = raw === '' ? null : Number(raw);
    if (value !== null && !(value > 0 && value <= 100)) {
      setNote({ ok: false, text: t('الهدف نسبة بين 1 و100.', 'The target is a percentage from 1 to 100.') });
      return;
    }
    change('target', () => call('/api/account/food-cost/target', 'PUT', { target: value }),
      value === null ? t('أُزيل الهدف وأُوقف التنبيه.', 'Target removed; the alert is off.')
        : t(`حُفظ الهدف ${value}%. يصلك تنبيه كل اثنين إن تجاوزه فرع في الأسبوع الماضي.`, `Target ${value}% saved. You get an alert each Monday if a branch went over it last week.`));
  }

  async function change(key: string, action: () => Promise<unknown>, done: string) {
    setBusy(key);
    setNote(null);
    try {
      await action();
      await load();
      setNote({ ok: true, text: done });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  const periods: [Period, string][] = [
    ['last-week', t('الأسبوع الماضي', 'Last week')],
    ['this-week', t('هذا الأسبوع', 'This week')],
    ['this-month', t('هذا الشهر', 'This month')],
    ['last-month', t('الشهر الماضي', 'Last month')],
  ];

  return (
    <NeuroCard id="food-cost" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <PieChart className="h-5 w-5 text-accent" aria-hidden />
          {t('تكلفة الطعام', 'Food cost')}
        </h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'المشتريات المرحّلة قبل الضريبة نسبةً إلى المبيعات قبل الضريبة. أخرج الموردين الذين ليسوا مواد (كالإيجار والكهرباء) من القائمة أدناه.',
            'Posted purchases before VAT as a share of sales before VAT. Leave out suppliers that are not food or drink (rent, utilities) in the list below.',
          )}
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t('الفترة', 'Period')}>
        {periods.map(([key, label]) => (
          <NeuroButton key={key} active={period === key} tone={period === key ? 'primary' : 'default'} onClick={() => setPeriod(key)}>{label}</NeuroButton>
        ))}
      </div>

      {state && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 p-3">
              <div className="text-xs text-mist">{t('تكلفة الطعام', 'Food cost')}</div>
              <div className={`mt-1 text-2xl font-semibold tabular-nums ${state.over ? 'text-red-300' : ''}`}>{pct(state.percent)}</div>
              {state.target !== null && <div className="text-xs text-mist">{t(`الهدف ${pct(state.target)}`, `Target ${pct(state.target)}`)}</div>}
            </div>
            <div className="rounded-xl border border-white/10 p-3">
              <div className="text-xs text-mist">{t('المشتريات قبل الضريبة', 'Purchases before VAT')}</div>
              <div className="mt-1 text-lg tabular-nums">{aed(state.cogs)}</div>
            </div>
            <div className="rounded-xl border border-white/10 p-3">
              <div className="text-xs text-mist">{t('المبيعات قبل الضريبة', 'Sales before VAT')}</div>
              <div className="mt-1 text-lg tabular-nums">{aed(state.sales)}</div>
            </div>
          </div>

          {state.is_holder && (
            <form onSubmit={saveTarget} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm">
                {t('الهدف (%)', 'Target (%)')}
                <NeuroInput inputMode="decimal" dir="ltr" value={target} onChange={event => setTarget(event.target.value)} placeholder="32" className="w-28 text-start" />
              </label>
              <NeuroButton type="submit" disabled={busy !== null}>
                {busy === 'target' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {t('احفظ الهدف', 'Save target')}
              </NeuroButton>
              <span className="text-xs text-mist">{t('يصلك تنبيه كل اثنين إن تجاوزه فرع. اتركه فارغاً لإيقاف التنبيه.', 'An alert each Monday if a branch goes over. Leave empty to turn it off.')}</span>
            </form>
          )}

          {state.missing_sales_days > 0 && (
            <p className="text-xs text-mist">{t(`${state.missing_sales_days} يوم مبيعات ناقص في هذه الفترة، فالنسبة أعلى من حقيقتها.`, `${state.missing_sales_days} sales days are missing, so the share reads higher than it is.`)}</p>
          )}

          {state.branches.length > 0 && (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[30rem] text-sm">
                <thead>
                  <tr className="text-mist">
                    <th className="py-2 text-start font-medium">{t('الفرع', 'Branch')}</th>
                    <th className="py-2 text-start font-medium">{t('المشتريات', 'Purchases')}</th>
                    <th className="py-2 text-start font-medium">{t('المبيعات', 'Sales')}</th>
                    <th className="py-2 text-start font-medium">{t('النسبة', 'Share')}</th>
                  </tr>
                </thead>
                <tbody>
                  {state.branches.map(row => (
                    <tr key={row.branch_id} className="border-t border-white/10">
                      <td className="max-w-[12rem] truncate py-2">{row.name}</td>
                      <td className="py-2 tabular-nums">{aed(row.cogs)}</td>
                      <td className="py-2 tabular-nums">{aed(row.sales)}</td>
                      <td className={`py-2 font-medium tabular-nums ${row.over ? 'text-red-300' : ''}`}>{pct(row.percent)}{row.over ? t(' فوق الهدف', ' over target') : ''}</td>
                    </tr>
                  ))}
                  {state.unassigned_cogs > 0 && (
                    <tr className="border-t border-white/10 text-mist">
                      <td className="py-2">{t('مشتريات بلا فرع', 'Purchases with no branch')}</td>
                      <td className="py-2 tabular-nums">{aed(state.unassigned_cogs)}</td>
                      <td className="py-2">—</td>
                      <td className="py-2">—</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {state.is_holder && state.invoices_without_branch.length > 0 && state.branch_options.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold">{t('فواتير بلا فرع', 'Invoices with no branch')}</h3>
              <ul className="mt-2 flex flex-col gap-2">
                {state.invoices_without_branch.map(invoice => (
                  <li key={invoice.reference} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{invoice.supplier}</span>
                    <span className="shrink-0 text-xs text-mist tabular-nums" dir="ltr">{invoice.date}</span>
                    <span className="shrink-0 tabular-nums">{aed(invoice.net)}</span>
                    <select
                      aria-label={t(`فرع فاتورة ${invoice.supplier}`, `Branch of ${invoice.supplier}'s invoice`)}
                      defaultValue=""
                      disabled={busy !== null}
                      onChange={event => {
                        const id = Number(event.target.value);
                        if (id) change(invoice.reference, () => call(`/api/account/food-cost/invoices/${invoice.reference}/branch`, 'PUT', { branch_id: id }), t('حُفظ فرع الفاتورة.', 'Invoice branch saved.'));
                      }}
                      className="rounded-xl border border-white/10 bg-transparent px-2 py-1"
                    >
                      <option value="" disabled>{t('اختر الفرع', 'Choose branch')}</option>
                      {state.branch_options.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {state.suppliers.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold">{t('الموردون في هذه الفترة', 'Suppliers in this period')}</h3>
              <ul className="mt-2 flex flex-col gap-1">
                {state.suppliers.map(supplier => (
                  <li key={supplier.name} className="flex items-center gap-2 text-sm">
                    <label className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={supplier.counted}
                        disabled={!state.is_holder || busy !== null}
                        onChange={() => change(`supplier-${supplier.name}`, () => call('/api/account/food-cost/supplier', 'PUT', { supplier: supplier.name, counted: !supplier.counted }),
                          supplier.counted ? t(`أُخرج «${supplier.name}» من تكلفة الطعام.`, `“${supplier.name}” left out of food cost.`) : t(`أُعيد «${supplier.name}» إلى تكلفة الطعام.`, `“${supplier.name}” counted again.`))}
                        className="h-4 w-4 shrink-0 accent-[var(--accent,#7c4dff)]"
                      />
                      <span className={`truncate ${supplier.counted ? '' : 'text-mist line-through'}`}>{supplier.name}</span>
                    </label>
                    <span className="shrink-0 tabular-nums">{aed(supplier.net)}</span>
                    {busy === `supplier-${supplier.name}` && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                  </li>
                ))}
              </ul>
              {state.is_holder && <p className="mt-1 text-xs text-mist">{t('العلامة تعني أن المورد يُحسب في تكلفة الطعام.', 'Ticked suppliers count in the food cost.')}</p>}
            </div>
          )}

          {state.cogs === 0 && state.suppliers.length === 0 && (
            <p className="text-sm text-mist">{t('لا توجد فواتير مشتريات مرحّلة في هذه الفترة.', 'No posted purchase invoices in this period.')}</p>
          )}
        </>
      )}

      <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
    </NeuroCard>
  );
}
