'use client';

import { useEffect, useState, type InputHTMLAttributes } from 'react';
import { Download, Loader2, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

type Employee = {
  id: number; name: string; person_id: string; routing_code: string; account: string;
  basic: string; allowances: string; active: boolean;
};
type State = { settings: { establishment_id: string; bank_routing_code: string } | null; employees: Employee[] };
type RunLine = Employee & { fixed: string; variable: string; unpaid_days: number; deduction: string; net: string };
type Run = {
  filename: string; content: string;
  summary: { month: string; days_in_month: number; employees: number; fixed_total: string; variable_total: string; total: string; lines: RunLine[] };
};
type Note = { ok: boolean; text: string } | null;
type Draft = { name: string; person_id: string; routing_code: string; account: string; basic: string; allowances: string };

const EMPTY: Draft = { name: '', person_id: '', routing_code: '', account: '', basic: '', allowances: '' };

/** The month before this one, as YYYY-MM: salaries are usually paid for the month just ended. */
function lastMonth(): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Account → payroll and the Wage Protection System: the employer's details, the employees, and
 * each month's salary file (SIF) to upload to the bank. IDs and accounts are encrypted on the
 * server; this page only ever sees their last four characters.
 */
export function Payroll() {
  const t = useT();
  const [state, setState] = useState<State | null>(null);
  const [employer, setEmployer] = useState({ establishment_id: '', bank_routing_code: '' });
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);
  const [month, setMonth] = useState(lastMonth());
  const [inputs, setInputs] = useState<Record<number, { variable: string; unpaid_days: string }>>({});
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  function take(next: State) {
    setState(next);
    if (next.settings) setEmployer(next.settings);
  }

  useEffect(() => {
    call<State>('/api/account/payroll').then(take).catch(failure => setNote({ ok: false, text: messageOf(failure) }));
  }, []);

  async function act(key: string, work: () => Promise<void>) {
    setBusy(key);
    setNote(null);
    try {
      await work();
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  const saveEmployer = () => act('employer', async () => {
    take(await call<State>('/api/account/payroll/settings', 'PUT', employer));
    setNote({ ok: true, text: t('حُفظت بيانات المنشأة.', 'Employer details saved.') });
  });

  const saveEmployee = () => act('employee', async () => {
    const body: Record<string, unknown> = { name: draft.name, routing_code: draft.routing_code, basic: Number(draft.basic) };
    body.allowances = draft.allowances === '' ? null : Number(draft.allowances);
    // On an edit an empty ID or account keeps the stored one.
    if (draft.person_id !== '' || editing === null) body.person_id = draft.person_id;
    if (draft.account !== '' || editing === null) body.account = draft.account;
    take(editing === null
      ? await call<State>('/api/account/payroll/employees', 'POST', body)
      : await call<State>(`/api/account/payroll/employees/${editing}`, 'PUT', body));
    setDraft(EMPTY);
    setEditing(null);
    setRun(null);
    setNote({ ok: true, text: t('حُفظ الموظف.', 'Employee saved.') });
  });

  const remove = (employee: Employee) => act(`remove-${employee.id}`, async () => {
    if (!window.confirm(t(`حذف ${employee.name} من الرواتب؟`, `Remove ${employee.name} from payroll?`))) return;
    take(await call<State>(`/api/account/payroll/employees/${employee.id}`, 'DELETE'));
    setRun(null);
  });

  const toggle = (employee: Employee) => act(`toggle-${employee.id}`, async () => {
    take(await call<State>(`/api/account/payroll/employees/${employee.id}`, 'PUT', { active: !employee.active }));
    setRun(null);
  });

  function edit(employee: Employee) {
    setEditing(employee.id);
    setDraft({ name: employee.name, person_id: '', routing_code: employee.routing_code, account: '', basic: employee.basic, allowances: employee.allowances });
  }

  const prepare = () => act('run', async () => {
    const lines = (state?.employees ?? []).filter(e => e.active).map(e => ({
      employee_id: e.id,
      variable: Number(inputs[e.id]?.variable || 0),
      unpaid_days: Number(inputs[e.id]?.unpaid_days || 0),
    }));
    setRun(await call<Run>('/api/account/payroll/run', 'POST', { month, lines }));
  });

  function download() {
    if (!run) return;
    const url = URL.createObjectURL(new Blob([run.content], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = run.filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  const active = (state?.employees ?? []).filter(e => e.active);
  const field = (key: keyof Draft, label: string, extra: Partial<InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <label className="flex flex-col gap-1 text-xs text-mist">
      {label}
      <NeuroInput value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <NeuroCard id="payroll" className="flex scroll-mt-24 flex-col gap-5 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Wallet className="h-5 w-5 text-accent" aria-hidden />
          {t('الرواتب ونظام حماية الأجور', 'Payroll and WPS')}
          {active.length > 0 && <NeuroPill tone="info">{t(`${active.length} موظف`, `${active.length} employees`)}</NeuroPill>}
        </h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'أدخل موظفيك مرة واحدة، ثم أعدّ كل شهر ملف الرواتب (SIF) بصيغة وزارة الموارد البشرية وارفعه إلى بنكك. الرقم الشخصي والآيبان يُحفظان مشفّرين، ولا تظهر هنا إلا آخر أربعة أرقام منهما.',
            'Enter your employees once, then each month prepare the salary file (SIF) in the Ministry’s format and upload it to your bank. Person numbers and IBANs are stored encrypted; only their last four digits show here.',
          )}
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('بيانات المنشأة', 'Employer')}</h3>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-xs text-mist">
            {t('رقم المنشأة لدى الوزارة (13 رقماً)', 'MOHRE establishment ID (13 digits)')}
            <NeuroInput dir="ltr" inputMode="numeric" value={employer.establishment_id} onChange={e => setEmployer({ ...employer, establishment_id: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-mist">
            {t('رمز توجيه بنك المنشأة (9 أرقام)', 'Employer bank routing code (9 digits)')}
            <NeuroInput dir="ltr" inputMode="numeric" value={employer.bank_routing_code} onChange={e => setEmployer({ ...employer, bank_routing_code: e.target.value })} />
          </label>
          <NeuroButton onClick={saveEmployer} disabled={busy !== null}>
            {busy === 'employer' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {t('احفظ', 'Save')}
          </NeuroButton>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('الموظفون', 'Employees')}</h3>
        {state && state.employees.length > 0 && (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-mist">
                <tr>
                  <th className="p-2 text-start">{t('الاسم', 'Name')}</th>
                  <th className="p-2 text-start">{t('الرقم الشخصي', 'Person no.')}</th>
                  <th className="p-2 text-start">{t('الآيبان', 'IBAN')}</th>
                  <th className="p-2 text-end">{t('الأساسي', 'Basic')}</th>
                  <th className="p-2 text-end">{t('البدلات', 'Allowances')}</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {state.employees.map(e => (
                  <tr key={e.id} className={e.active ? '' : 'opacity-50'}>
                    <td className="p-2">{e.name}</td>
                    <td className="p-2" dir="ltr">{e.person_id}</td>
                    <td className="p-2" dir="ltr">{e.account}</td>
                    <td className="p-2 text-end tabular-nums">{e.basic}</td>
                    <td className="p-2 text-end tabular-nums">{e.allowances}</td>
                    <td className="flex justify-end gap-1 p-2">
                      <NeuroButton className="min-h-8 px-2" onClick={() => toggle(e)} disabled={busy !== null}>
                        {e.active ? t('إيقاف', 'Pause') : t('تفعيل', 'Resume')}
                      </NeuroButton>
                      <NeuroButton className="min-h-8 px-2" onClick={() => edit(e)} disabled={busy !== null} aria-label={t('تعديل', 'Edit')}>
                        <Pencil className="h-4 w-4" aria-hidden />
                      </NeuroButton>
                      <NeuroButton className="min-h-8 px-2" onClick={() => remove(e)} disabled={busy !== null} aria-label={t('حذف', 'Remove')}>
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </NeuroButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-3">
          {field('name', t('الاسم', 'Name'))}
          {field('person_id', editing === null ? t('الرقم الشخصي لدى الوزارة (14 خانة)', 'MOHRE person number (14)') : t('الرقم الشخصي (اتركه فارغاً لإبقائه)', 'Person number (blank keeps it)'), { dir: 'ltr' })}
          {field('routing_code', t('رمز توجيه بنك الموظف (9 أرقام)', 'Employee bank routing code (9)'), { dir: 'ltr', inputMode: 'numeric' })}
          {field('account', editing === null ? t('الآيبان أو رقم الحساب', 'IBAN or account') : t('الآيبان (اتركه فارغاً لإبقائه)', 'IBAN (blank keeps it)'), { dir: 'ltr' })}
          {field('basic', t('الراتب الأساسي الشهري (درهم)', 'Monthly basic (AED)'), { inputMode: 'decimal', type: 'number', min: 0 })}
          {field('allowances', t('البدلات الثابتة الشهرية (درهم)', 'Monthly fixed allowances (AED)'), { inputMode: 'decimal', type: 'number', min: 0 })}
        </div>
        <div className="flex flex-wrap gap-2">
          <NeuroButton tone="primary" onClick={saveEmployee} disabled={busy !== null || draft.name.trim() === ''}>
            {busy === 'employee' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
            {editing === null ? t('أضف الموظف', 'Add employee') : t('احفظ التعديل', 'Save changes')}
          </NeuroButton>
          {editing !== null && (
            <NeuroButton onClick={() => { setEditing(null); setDraft(EMPTY); }}>{t('إلغاء', 'Cancel')}</NeuroButton>
          )}
        </div>
      </section>

      {active.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t('كشف الشهر', 'This month’s payroll')}</h3>
          <p className="text-xs leading-6 text-mist">
            {t(
              'أدخل المبالغ المتغيرة (إضافي، عمولة) وأيام الإجازة بلا راتب. يُخصم عن كل يوم إجازة بلا راتب جزء من 30 من الراتب الثابت الشهري.',
              'Enter variable pay (overtime, commission) and unpaid leave days. Each unpaid day takes a 30th of the monthly fixed pay.',
            )}
          </p>
          <label className="flex max-w-xs flex-col gap-1 text-xs text-mist">
            {t('الشهر', 'Month')}
            <NeuroInput type="month" dir="ltr" value={month} onChange={e => { setMonth(e.target.value); setRun(null); }} />
          </label>
          <div className="grid gap-2">
            {active.map(e => (
              <div key={e.id} className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_10rem]">
                <span className="truncate text-sm">{e.name}</span>
                <label className="flex flex-col gap-1 text-xs text-mist">
                  {t('متغير (درهم)', 'Variable (AED)')}
                  <NeuroInput type="number" min={0} inputMode="decimal" value={inputs[e.id]?.variable ?? ''}
                    onChange={ev => { setInputs({ ...inputs, [e.id]: { variable: ev.target.value, unpaid_days: inputs[e.id]?.unpaid_days ?? '' } }); setRun(null); }} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-mist">
                  {t('أيام بلا راتب', 'Unpaid days')}
                  <NeuroInput type="number" min={0} max={31} inputMode="numeric" value={inputs[e.id]?.unpaid_days ?? ''}
                    onChange={ev => { setInputs({ ...inputs, [e.id]: { variable: inputs[e.id]?.variable ?? '', unpaid_days: ev.target.value } }); setRun(null); }} />
                </label>
              </div>
            ))}
          </div>
          <div>
            <NeuroButton tone="primary" onClick={prepare} disabled={busy !== null || !state?.settings}>
              {busy === 'run' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t('أعدّ كشف الشهر', 'Prepare the month')}
            </NeuroButton>
            {!state?.settings && <p className="mt-1 text-xs text-mist">{t('احفظ بيانات المنشأة أولاً.', 'Save the employer details first.')}</p>}
          </div>

          {run && (
            <div className="flex flex-col gap-2 rounded-[14px] bg-night/40 p-3">
              <div className="relative overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-mist">
                    <tr>
                      <th className="p-2 text-start">{t('الموظف', 'Employee')}</th>
                      <th className="p-2 text-end">{t('الثابت', 'Fixed')}</th>
                      <th className="p-2 text-end">{t('الخصم', 'Deduction')}</th>
                      <th className="p-2 text-end">{t('المتغير', 'Variable')}</th>
                      <th className="p-2 text-end">{t('الصافي', 'Net')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {run.summary.lines.map(line => (
                      <tr key={line.id}>
                        <td className="p-2">{line.name}</td>
                        <td className="p-2 text-end tabular-nums">{(Number(line.basic) + Number(line.allowances)).toFixed(2)}</td>
                        <td className="p-2 text-end tabular-nums">{line.deduction}</td>
                        <td className="p-2 text-end tabular-nums">{line.variable}</td>
                        <td className="p-2 text-end font-semibold tabular-nums">{line.net}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm">
                {t(`إجمالي رواتب ${run.summary.month}: `, `Total for ${run.summary.month}: `)}
                <strong className="tabular-nums">{run.summary.total}</strong> {t('درهم', 'AED')}
              </p>
              <div>
                <NeuroButton tone="primary" onClick={download}>
                  <Download className="h-4 w-4" aria-hidden />
                  {t('نزّل ملف الرواتب (SIF)', 'Download the salary file (SIF)')}
                </NeuroButton>
                <p className="mt-1 text-xs text-mist" dir="ltr">{run.filename}</p>
              </div>
            </div>
          )}
        </section>
      )}

      <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
    </NeuroCard>
  );
}
