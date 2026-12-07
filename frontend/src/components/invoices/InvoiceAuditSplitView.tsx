'use client';

import { useMemo, useState } from 'react';
import { FileText, Loader2, Minus, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { DecisionGatePill } from '@/components/invoices/DecisionGatePill';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';
import { calculateInvoice, DEFAULT_THRESHOLD_AED, formatAed, isValidTrn, MAX_QUANTITY, MAX_UNIT_PRICE } from '@/lib/invoices/invoiceMath';
import type { InvoiceHeader, PostLedgerResult } from '@/types/automation';
import { cn } from '@/lib/utils';

/** Text as typed, so "12." and "0.5" can be edited; converted only for the maths. */
interface DraftLine {
  key: number;
  description: string;
  quantity: string;
  unit_price: string;
  taxable: boolean;
}

// Demonstration invoice: 45,000.00 AED including VAT, just under the 50,000 gate.
const SAMPLE_HEADER: InvoiceHeader = {
  supplier_name: 'مؤسسة الخليج للتوريدات الإنشائية',
  supplier_trn: '100123456700003',
  invoice_number: 'INV-2026-0042',
  invoice_date: '2026-12-01',
  po_reference: 'PO-7781',
};
const SAMPLE_LINES: DraftLine[] = [
  { key: 1, description: 'جسور حديدية مقاس 200', quantity: '10', unit_price: '3000', taxable: true },
  { key: 2, description: 'مسح هندسي للموقع', quantity: '1', unit_price: '12857.14', taxable: true },
];

const toNumber = (value: string) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

export function InvoiceAuditSplitView() {
  const [header, setHeader] = useState<InvoiceHeader>(SAMPLE_HEADER);
  const [lines, setLines] = useState<DraftLine[]>(SAMPLE_LINES);
  const [zoom, setZoom] = useState(100);
  const [posting, setPosting] = useState(false);
  const [posted, setPosted] = useState<PostLedgerResult | null>(null);

  const totals = useMemo(
    () => calculateInvoice(lines.map(l => ({ description: l.description, quantity: toNumber(l.quantity), unit_price: toNumber(l.unit_price), taxable: l.taxable })), DEFAULT_THRESHOLD_AED),
    [lines],
  );

  const trnValid = isValidTrn(header.supplier_trn);
  const linesValid = lines.length > 0 && lines.every(l => l.description.trim() && toNumber(l.quantity) <= MAX_QUANTITY && toNumber(l.unit_price) <= MAX_UNIT_PRICE);
  const canPost = trnValid && linesValid && header.supplier_name.trim() && header.invoice_number.trim() && !posting;

  const update = (key: number, patch: Partial<DraftLine>) => {
    setPosted(null);
    setLines(previous => previous.map(line => (line.key === key ? { ...line, ...patch } : line)));
  };
  const addLine = () => {
    setPosted(null);
    setLines(previous => [...previous, { key: Math.max(0, ...previous.map(l => l.key)) + 1, description: '', quantity: '1', unit_price: '0', taxable: true }]);
  };
  const removeLine = (key: number) => {
    setPosted(null);
    setLines(previous => previous.filter(line => line.key !== key));
  };
  const editHeader = (patch: Partial<InvoiceHeader>) => {
    setPosted(null);
    setHeader(previous => ({ ...previous, ...patch }));
  };

  async function post() {
    if (!canPost) return;
    setPosting(true);
    try {
      const response = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'post',
          invoice: header,
          lines: totals.lines.map(({ description, quantity, unit_price, taxable }) => ({ description: description.trim(), quantity, unit_price, taxable })),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) {
        const suffix = typeof body?.reference === 'string' ? ` (${body.reference})` : '';
        throw new Error((typeof body?.error === 'string' ? body.error : 'تعذر ترحيل الفاتورة.') + suffix);
      }
      setPosted(body);
      if (body.status === 'posted') toast.success(`تم الترحيل إلى دفتر الأستاذ — المرجع ${body.reference}`);
      else toast.warning(`بانتظار اعتماد الإدارة — المرجع ${body.reference}${body.escalation_status === 'sent' ? '، أُرسل طلب واتساب.' : '، يلزم إبلاغ الإدارة يدوياً.'}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر ترحيل الفاتورة.');
    } finally {
      setPosting(false);
    }
  }

  return (
    // RTL: the first column sits on the right (live editor), the second on the left (document).
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
      <NeuroCard className="flex min-w-0 flex-col gap-5" aria-label="محرر البنود">
        <h2 className="text-base font-bold">بيانات الفاتورة والبنود</h2>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <Field label="اسم المورد">
            <NeuroInput value={header.supplier_name} onChange={e => editHeader({ supplier_name: e.target.value })} maxLength={255} />
          </Field>
          <Field label="الرقم الضريبي (TRN)" error={!trnValid ? 'يجب أن يتكون من 15 رقماً' : undefined}>
            <NeuroInput
              dir="ltr"
              inputMode="numeric"
              value={header.supplier_trn}
              onChange={e => editHeader({ supplier_trn: e.target.value.replace(/\D/g, '').slice(0, 15) })}
              aria-invalid={!trnValid}
              className="text-left font-mono tabular-nums"
            />
          </Field>
          <Field label="رقم الفاتورة">
            <NeuroInput dir="ltr" value={header.invoice_number} onChange={e => editHeader({ invoice_number: e.target.value })} maxLength={64} className="text-left" />
          </Field>
          <Field label="مرجع أمر الشراء">
            <NeuroInput dir="ltr" value={header.po_reference} onChange={e => editHeader({ po_reference: e.target.value })} maxLength={64} className="text-left" />
          </Field>
          <Field label="تاريخ الفاتورة">
            <NeuroInput type="date" dir="ltr" value={header.invoice_date} onChange={e => editHeader({ invoice_date: e.target.value })} className="text-left" />
          </Field>
        </div>

        <div className="scrollbar-thin relative -mx-2 overflow-x-auto px-2 py-1">
          <table className="w-full min-w-[40rem] border-separate border-spacing-y-2 text-sm">
            <thead>
              <tr className="text-xs text-mist">
                <th className="px-2 text-start font-semibold">الوصف</th>
                <th className="w-20 px-2 text-start font-semibold">الكمية</th>
                <th className="w-28 px-2 text-start font-semibold">سعر الوحدة</th>
                <th className="w-16 px-2 text-center font-semibold">خاضع</th>
                <th className="w-24 px-2 text-end font-semibold">الصافي</th>
                <th className="w-20 px-2 text-end font-semibold">الضريبة 5%</th>
                <th className="w-10 px-2"><span className="sr-only">حذف</span></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => {
                const computed = totals.lines[index];
                return (
                  <tr key={line.key}>
                    <td className="px-1">
                      <NeuroInput value={line.description} onChange={e => update(line.key, { description: e.target.value })} aria-label={`وصف البند ${index + 1}`} maxLength={500} />
                    </td>
                    <td className="px-1">
                      <NeuroInput
                        type="number" dir="ltr" min={0} max={MAX_QUANTITY} step="any"
                        value={line.quantity}
                        onChange={e => update(line.key, { quantity: e.target.value })}
                        aria-label={`كمية البند ${index + 1}`}
                        className="text-left tabular-nums"
                      />
                    </td>
                    <td className="px-1">
                      <NeuroInput
                        type="number" dir="ltr" min={0} max={MAX_UNIT_PRICE} step="0.01"
                        value={line.unit_price}
                        onChange={e => update(line.key, { unit_price: e.target.value })}
                        aria-label={`سعر وحدة البند ${index + 1}`}
                        className="text-left tabular-nums"
                      />
                    </td>
                    <td className="px-1 text-center">
                      <input
                        type="checkbox"
                        checked={line.taxable}
                        onChange={e => update(line.key, { taxable: e.target.checked })}
                        aria-label={`البند ${index + 1} خاضع للضريبة`}
                        className="h-5 w-5 accent-najem-cyan"
                      />
                    </td>
                    <td className="whitespace-nowrap px-2 text-end tabular-nums" dir="ltr">{formatAed(computed.net)}</td>
                    <td className="whitespace-nowrap px-2 text-end tabular-nums" dir="ltr">{formatAed(computed.vat)}</td>
                    <td className="px-1">
                      <NeuroButton onClick={() => removeLine(line.key)} aria-label={`حذف البند ${index + 1}`} className="h-9 w-9 px-0" disabled={lines.length === 1}>
                        <Trash2 className="h-4 w-4" />
                      </NeuroButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <NeuroButton onClick={addLine} className="self-start">
          <Plus className="h-4 w-4" />
          إضافة بند
        </NeuroButton>

        <NeuroCard inset className="flex flex-col gap-2 p-4 text-sm">
          <TotalRow label="المجموع قبل الضريبة" value={totals.subtotal} />
          <TotalRow label="ضريبة القيمة المضافة (5%)" value={totals.vat_total} />
          <TotalRow label="الإجمالي المستحق" value={totals.grand_total} strong />
        </NeuroCard>

        <div className="flex flex-wrap items-center gap-3">
          <DecisionGatePill decision={totals.decision} thresholdAed={totals.threshold_aed} />
          <NeuroButton tone="primary" onClick={post} disabled={!canPost} className="ms-auto">
            {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            ترحيل إلى دفتر الأستاذ
          </NeuroButton>
        </div>

        {posted && (
          <NeuroCard inset className="flex flex-col gap-2 p-4 text-sm" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">المرجع</span>
              <span className="font-mono" dir="ltr">{posted.reference}</span>
              <NeuroPill tone={posted.status === 'posted' ? 'success' : 'warning'} className="ms-auto">
                {posted.status === 'posted' ? 'مرحّلة' : 'بانتظار الاعتماد'}
              </NeuroPill>
            </div>
            <table className="w-full text-xs">
              <tbody>
                {posted.ledger_entries.map(entry => (
                  <tr key={entry.code}>
                    <td className="py-1 font-mono" dir="ltr">{entry.code}</td>
                    <td className="py-1">{entry.name_ar}</td>
                    <td className="py-1 text-end tabular-nums" dir="ltr">{entry.debit ? `${formatAed(entry.debit)} مدين` : ''}</td>
                    <td className="py-1 text-end tabular-nums" dir="ltr">{entry.credit ? `${formatAed(entry.credit)} دائن` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </NeuroCard>
        )}
      </NeuroCard>

      <NeuroCard className="flex min-w-0 flex-col gap-4" aria-label="معاينة المستند">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 shrink-0" aria-hidden />
          <h2 className="me-auto truncate text-base font-bold">معاينة فاتورة المورد</h2>
          <NeuroButton onClick={() => setZoom(z => Math.max(70, z - 10))} aria-label="تصغير" className="h-9 w-9 px-0" disabled={zoom <= 70}>
            <Minus className="h-4 w-4" />
          </NeuroButton>
          <span className="w-12 text-center text-xs tabular-nums" dir="ltr">{zoom}%</span>
          <NeuroButton onClick={() => setZoom(z => Math.min(140, z + 10))} aria-label="تكبير" className="h-9 w-9 px-0" disabled={zoom >= 140}>
            <Plus className="h-4 w-4" />
          </NeuroButton>
        </div>

        <div className="scrollbar-thin relative max-h-[calc(100dvh-14rem)] overflow-auto rounded-2xl p-4 shadow-well">
          <article
            className="mx-auto w-full max-w-[42rem] origin-top rounded-lg bg-abyss p-6 text-xs leading-6 text-ink shadow-raised"
            style={{ zoom: zoom / 100 }}
          >
            <header className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div className="min-w-0">
                <p className="truncate text-base font-bold">{header.supplier_name || '—'}</p>
                <p>الرقم الضريبي: <span className={cn('font-mono', !trnValid && 'text-red-300')} dir="ltr">{header.supplier_trn || '—'}</span></p>
              </div>
              <div className="shrink-0 text-end">
                <p className="text-base font-bold">فاتورة ضريبية</p>
                <p dir="ltr" className="font-mono">{header.invoice_number || '—'}</p>
                <p dir="ltr">{header.invoice_date || '—'}</p>
              </div>
            </header>
            <dl className="grid grid-cols-2 gap-2 py-3">
              <div><dt className="text-mist">إلى</dt><dd className="flex items-center gap-2"><span className="shrink-0 rounded-md bg-[#F4F7FC] p-0.5"><NajemBrandMark variant="icon" height={18} /></span> نجم للذكاء الاصطناعي</dd></div>
              <div><dt className="text-mist">مرجع أمر الشراء</dt><dd dir="ltr" className="text-end font-mono">{header.po_reference || '—'}</dd></div>
            </dl>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-white/15 text-mist">
                  <th className="py-1 text-start font-medium">البيان</th>
                  <th className="py-1 text-end font-medium">الكمية</th>
                  <th className="py-1 text-end font-medium">السعر</th>
                  <th className="py-1 text-end font-medium">الصافي</th>
                  <th className="py-1 text-end font-medium">الضريبة</th>
                </tr>
              </thead>
              <tbody>
                {totals.lines.map((line, i) => (
                  <tr key={i} className="border-b border-white/5">
                    <td className="py-1">{line.description || '—'}{!line.taxable && <span className="text-mist"> (معفى)</span>}</td>
                    <td className="py-1 text-end tabular-nums" dir="ltr">{line.quantity}</td>
                    <td className="py-1 text-end tabular-nums" dir="ltr">{formatAed(line.unit_price)}</td>
                    <td className="py-1 text-end tabular-nums" dir="ltr">{formatAed(line.net)}</td>
                    <td className="py-1 text-end tabular-nums" dir="ltr">{formatAed(line.vat)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="ms-auto mt-4 w-full max-w-[16rem] space-y-1">
              <TotalRow label="المجموع" value={totals.subtotal} />
              <TotalRow label="الضريبة 5%" value={totals.vat_total} />
              <TotalRow label="الإجمالي (درهم)" value={totals.grand_total} strong />
            </div>
          </article>
        </div>
      </NeuroCard>
    </div>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold">
      {label}
      {children}
      {error && <span className="font-normal text-red-300">{error}</span>}
    </label>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={cn('flex items-baseline gap-3', strong && 'text-base font-bold')}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="shrink-0 whitespace-nowrap tabular-nums" dir="ltr">{formatAed(value)}</span>
    </div>
  );
}
