'use client';

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { BellRing, Camera, Loader2, Receipt, Trash2 } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { readZReport } from '@/lib/closings/zReport';
import { useLocale, useT } from '@/lib/useT';

type Day = { date: string; branch_id: number; branch: string | null; orders: number | null; net: number; vat: number; total: number; cash: number | null; card: number | null; note: string | null };
type Branch = { id: number; name: string };
type State = { foodics_linked: boolean; today: string; days: Day[]; reminder: boolean; email: string; is_holder: boolean; branches: Branch[] };
type Note = { ok: boolean; text: string } | null;

const FIELDS = ['total', 'vat', 'orders', 'cash', 'card'] as const;
type Field = (typeof FIELDS)[number];

const aed = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Account → «إقفال اليوم»: the day's sales from the till's end-of-day report, entered by hand when
 * no point of sale is linked. They feed the weekly report and the VAT draft like Foodics days do.
 */
export function DailyClosing({ refresh = 0, onChange }: { refresh?: number; onChange?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const photo = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<Set<Field>>(new Set());
  const [reading, setReading] = useState<string | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [date, setDate] = useState('');
  const [branch, setBranch] = useState<number>(0);
  const [values, setValues] = useState<Record<Field, string>>({ total: '', vat: '', orders: '', cash: '', card: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    call<State>('/api/account/closings')
      .then(next => {
        setState(next);
        setDate(current => current || next.today);
        setBranch(current => (next.branches.some(b => b.id === current) ? current : next.branches[0]?.id ?? 0));
      })
      .catch(failure => setNote({ ok: false, text: messageOf(failure) }));
  }, [refresh]);

  const branchName = (id: number) => state?.branches.find(b => b.id === id)?.name ?? '';

  const labels: Record<Field, string> = {
    total: t('إجمالي المبيعات شامل الضريبة (درهم)', 'Sales including VAT (AED)'),
    vat: t('مبلغ الضريبة بالدرهم (اختياري)', 'VAT amount in AED (optional)'),
    orders: t('عدد الطلبات (اختياري)', 'Orders (optional)'),
    cash: t('نقداً (اختياري)', 'Cash (optional)'),
    card: t('بطاقات (اختياري)', 'Card (optional)'),
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy('save');
    setNote(null);
    const body: Record<string, unknown> = { date, ...(state && state.branches.length > 0 ? { branch_id: branch } : {}) };
    for (const field of FIELDS) {
      const raw = values[field].replace(/[,\s]/g, '');
      // «5%» in the VAT field is the rate: left out, so the server works VAT out at 5%.
      if (field === 'vat' && /[%٪]/.test(raw)) {
        if (Number(raw.replace(/[%٪]/g, '')) === 5) continue;
        setNote({ ok: false, text: t('ضريبة القيمة المضافة في الإمارات 5%. اترك الخانة فارغة أو اكتب مبلغ الضريبة بالدرهم.', 'UAE VAT is 5%. Leave the field empty or enter the VAT amount in AED.') });
        setBusy(null);
        return;
      }
      if (raw !== '') body[field] = field === 'orders' ? Math.round(Number(raw)) : Number(raw);
    }
    try {
      const next = await call<State>('/api/account/closings', 'PUT', body);
      setState(next);
      setValues({ total: '', vat: '', orders: '', cash: '', card: '' });
      setRead(new Set());
      onChange?.();
      const where = branch ? ` — ${branchName(branch)}` : '';
      setNote({ ok: true, text: t(`حُفظ إقفال يوم ${date}${where}.`, `Closing for ${date}${where} saved.`) });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  /**
   * A photo or PDF of the till's end-of-day report, read in this browser (a PDF's text through the
   * in-memory reader, a photo by optical recognition). The figures fill the form to be checked and
   * saved. A photo is not uploaded; a PDF is read on the server in memory and not kept.
   */
  async function readPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !state) return;
    setBusy('photo');
    setNote(null);
    setRead(new Set());
    try {
      const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      let text = '';
      let scanned = !pdf;
      if (pdf) {
        const form = new FormData();
        form.append('file', file);
        const response = await fetch('/api/invoices/read', { method: 'POST', body: form });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذرت قراءة الملف.', 'Could not read the file.'));
        text = body.text;
        scanned = Boolean(body.scanned);
      }
      if (scanned) {
        setReading(t('تحميل محرك التعرّف الضوئي', 'Loading the OCR engine'));
        const { ocrImage, ocrPdf } = await import('@/lib/invoices/ocr');
        const progress = (p: { label: string; percent: number }) => setReading(`${p.label} ${p.percent}%`);
        text = pdf ? (await ocrPdf(file, progress, locale, 2)).text : await ocrImage(file, progress, locale);
      }
      const report = readZReport(text);
      if (report.total === undefined) {
        setNote({ ok: false, text: t('لم يجد نجم إجمالي المبيعات في الصورة. جرّب صورة أوضح للتقرير كاملاً، أو أدخل الأرقام يدوياً.', 'Najem found no sales total in the image. Try a sharper photo of the whole report, or enter the figures by hand.') });
        return;
      }
      const filled = new Set<Field>();
      const next: Record<Field, string> = { total: '', vat: '', orders: '', cash: '', card: '' };
      for (const field of FIELDS) {
        const value = report[field];
        if (value !== undefined) {
          next[field] = field === 'orders' ? String(value) : value.toFixed(2);
          filled.add(field);
        }
      }
      setValues(next);
      setRead(filled);
      const dated = report.date && report.date <= state.today ? report.date : null;
      if (dated) setDate(dated);
      const warnings = report.warnings.map(([ar, en]) => t(ar, en)).join(' ');
      setNote({
        ok: report.warnings.length === 0,
        text: t(
          `قرأ نجم ${filled.size} ${filled.size === 1 ? 'رقماً' : 'أرقام'} من التقرير${dated ? ` ليوم ${dated}` : ''}. راجعها مع الورقة ثم اضغط «احفظ إقفال اليوم».`,
          `Najem read ${filled.size} figure${filled.size === 1 ? '' : 's'} from the report${dated ? ` for ${dated}` : ''}. Check them against the paper, then press “Save the closing”.`,
        ) + (warnings ? ` ${warnings}` : ''),
      });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setReading(null);
      setBusy(null);
    }
  }

  async function toggleReminder() {
    if (!state) return;
    setBusy('reminder');
    setNote(null);
    try {
      const next = await call<State>('/api/account/closings/reminder', 'PUT', { enabled: !state.reminder });
      setState(next);
      setNote({ ok: true, text: next.reminder
        ? t(`فُعّل التذكير. إن لم يُسجَّل إقفال الأمس، يصلك تنبيه في نجم وبريد إلى ${next.email} الساعة 11 صباحاً.`, `Reminder on. If yesterday has no closing, you get a note in Najem and an email to ${next.email} at 11 am.`)
        : t('أُوقف التذكير.', 'Reminder off.') });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function remove(day: Day) {
    const key = `${day.date}-${day.branch_id}`;
    setBusy(key);
    setNote(null);
    try {
      setState(await call<State>(`/api/account/closings/${day.date}${day.branch_id ? `?branch_id=${day.branch_id}` : ''}`, 'DELETE'));
      onChange?.();
      const where = day.branch ? ` — ${day.branch}` : '';
      setNote({ ok: true, text: t(`حُذف إقفال يوم ${day.date}${where}.`, `Closing for ${day.date}${where} removed.`) });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <NeuroCard id="daily-closing" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Receipt className="h-5 w-5 text-accent" aria-hidden />
          {t('إقفال اليوم', 'Daily closing')}
        </h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'أدخل أرقام تقرير نهاية اليوم من جهاز الكاشير، أو اكتبها لنجم في المحادثة («مبيعات اليوم 4,200 شامل الضريبة و130 طلب»). تدخل في التقرير الأسبوعي ومسودة إقرار ضريبة القيمة المضافة. إن لم تُدخل الضريبة، تُحسب 5% من الإجمالي.',
            'Enter the till’s end-of-day figures, or tell Najem in chat (“today’s sales 4,200 with VAT, 130 orders”). They feed the weekly report and the VAT draft. Without a VAT figure, 5% inside the total is used.',
          )}
        </p>
        {state?.foodics_linked && (
          <p className="mt-1 text-xs text-mist">{t('Foodics مربوط بحسابك، فيأخذ نجم المبيعات منه، ولا تُستخدم الأيام المدخلة هنا.', 'Foodics is linked, so Najem reads sales from it and does not use the days entered here.')}</p>
        )}
      </div>

      {state && (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={photo} type="file" accept="image/*,.pdf" className="hidden" onChange={readPhoto} />
          <NeuroButton onClick={() => photo.current?.click()} disabled={busy !== null}>
            {busy === 'photo' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Camera className="h-4 w-4" aria-hidden />}
            {t('اقرأ صورة تقرير نهاية اليوم', 'Read a photo of the end-of-day report')}
          </NeuroButton>
          <span id="zreport-read" className="text-xs text-mist">
            {reading ?? (read.size > 0
              ? t('الحقول المحاطة قرأها نجم من الصورة.', 'Outlined fields were read from the photo.')
              : t('الصورة تُقرأ على جهازك ولا تُرفع. ملف PDF يُقرأ على خادم نجم ولا يُحفظ.', 'A photo is read on your device and not uploaded. A PDF is read on Najem’s server and not kept.'))}
          </span>
        </div>
      )}

      {state && (
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-3">
          {state.branches.length > 0 && (
            <label className="flex flex-col gap-1 text-sm">
              {t('الفرع', 'Branch')}
              <select
                value={branch}
                onChange={event => setBranch(Number(event.target.value))}
                disabled={state.branches.length === 1}
                className="rounded-xl border border-white/10 bg-transparent px-3 py-2"
              >
                {state.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            {t('اليوم', 'Day')}
            <NeuroInput type="date" required max={state.today} value={date} onChange={event => setDate(event.target.value)} dir="ltr" />
          </label>
          {FIELDS.map(field => (
            <label key={field} className="flex flex-col gap-1 text-sm">
              {labels[field]}
              <NeuroInput
                inputMode={field === 'orders' ? 'numeric' : 'decimal'}
                dir="ltr"
                required={field === 'total'}
                value={values[field]}
                onChange={event => {
                  setValues(current => ({ ...current, [field]: event.target.value }));
                  setRead(current => {
                    const next = new Set(current);
                    next.delete(field);
                    return next;
                  });
                }}
                className={read.has(field) ? 'text-start ring-1 ring-accent/60' : 'text-start'}
                aria-describedby={read.has(field) ? 'zreport-read' : undefined}
              />
            </label>
          ))}
          <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
            <NeuroButton type="submit" tone="primary" disabled={busy !== null}>
              {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t('احفظ إقفال اليوم', 'Save the closing')}
            </NeuroButton>
            {!state.foodics_linked && (
              <NeuroButton onClick={toggleReminder} disabled={busy !== null}>
                {busy === 'reminder' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <BellRing className="h-4 w-4" aria-hidden />}
                {state.reminder ? t('أوقف تذكير الإقفال', 'Turn off the reminder') : t('ذكّرني إن نسيت الإقفال', 'Remind me if I forget')}
              </NeuroButton>
            )}
            {state.reminder && !state.foodics_linked && <NeuroPill tone="success">{t('التذكير مفعّل', 'Reminder on')}</NeuroPill>}
          </div>
        </form>
      )}

      <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>

      {state && state.days.length > 0 && (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="text-mist">
                <th className="py-2 text-start font-medium">{t('اليوم', 'Day')}</th>
                {state.days.some(d => d.branch_id > 0) && <th className="py-2 text-start font-medium">{t('الفرع', 'Branch')}</th>}
                <th className="py-2 text-start font-medium">{t('الطلبات', 'Orders')}</th>
                <th className="py-2 text-start font-medium">{t('قبل الضريبة', 'Before VAT')}</th>
                <th className="py-2 text-start font-medium">{t('الضريبة', 'VAT')}</th>
                <th className="py-2 text-start font-medium">{t('الإجمالي', 'Total')}</th>
                <th className="py-2" aria-label={t('حذف', 'Remove')} />
              </tr>
            </thead>
            <tbody>
              {state.days.map(day => (
                <tr key={`${day.date}-${day.branch_id}`} className="border-t border-white/10">
                  <td className="py-2 tabular-nums" dir="ltr">{day.date}</td>
                  {state.days.some(d => d.branch_id > 0) && <td className="max-w-[10rem] truncate py-2">{day.branch ?? t('بلا فرع', 'No branch')}</td>}
                  <td className="py-2 tabular-nums">{day.orders ?? '—'}</td>
                  <td className="py-2 tabular-nums">{aed(day.net)}</td>
                  <td className="py-2 tabular-nums">{aed(day.vat)}</td>
                  <td className="py-2 tabular-nums">{aed(day.total)}</td>
                  <td className="py-2 text-end">
                    <button
                      type="button"
                      onClick={() => remove(day)}
                      disabled={busy !== null}
                      className="rounded p-1 text-mist hover:text-red-300 disabled:opacity-50"
                      aria-label={t(`احذف إقفال ${day.date}`, `Remove ${day.date}`)}
                    >
                      {busy === `${day.date}-${day.branch_id}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </NeuroCard>
  );
}
