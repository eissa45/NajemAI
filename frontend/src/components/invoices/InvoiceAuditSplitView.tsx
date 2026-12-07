'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, FileText, Loader2, Minus, Plus, Send, ShieldCheck, Trash2, Upload, X, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { DecisionGatePill } from '@/components/invoices/DecisionGatePill';
import { InvoiceReviewDialog } from '@/components/invoices/InvoiceReviewDialog';
import { InvoiceSteps } from '@/components/invoices/InvoiceSteps';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';
import { findAgent } from '@/lib/agents/catalog';
import { formatAed, isValidTrn, MAX_QUANTITY, MAX_UNIT_PRICE } from '@/lib/invoices/invoiceMath';
import { auditInvoice, invoiceKey, readInvoiceText, type AuditNote, type ReadInvoice } from '@/lib/invoices/invoiceReader';
import { DEFAULT_STEPS, normalizeSteps, protectInvoice, type StepId } from '@/lib/invoices/invoiceSteps';
import type { OcrProgress } from '@/lib/invoices/ocr';
import type { InvoiceHeader, PostLedgerResult } from '@/types/automation';
import { cn } from '@/lib/utils';

const UPLOAD_ACCEPT = '.pdf,.csv,.txt,.png,.jpg,.jpeg,.webp';
const SEEN_KEY = 'najem.audited-invoices';
const STEPS_KEY = 'najem.invoice-steps';

type Source = { name: string; kind: 'pdf' | 'image' | 'text'; url: string; text?: string; note?: string; ocr?: boolean };

const readSeen = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
};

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
  const [source, setSource] = useState<Source | null>(null);
  const [stated, setStated] = useState<ReadInvoice['stated'] | null>(null);
  const [reading, setReading] = useState(false);
  const [ocr, setOcr] = useState<OcrProgress | null>(null);
  const [view, setView] = useState<'original' | 'rebuilt'>('rebuilt');
  const [seen, setSeen] = useState<string[]>([]);
  const [steps, setSteps] = useState<StepId[]>(DEFAULT_STEPS);
  const [reviewing, setReviewing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const has = (id: StepId) => steps.includes(id);

  useEffect(() => {
    setSeen(readSeen());
    try {
      const saved = localStorage.getItem(STEPS_KEY);
      if (saved) setSteps(normalizeSteps(JSON.parse(saved)));
    } catch {
      // Unreadable choice: keep the default procedure.
    }
  }, []);

  const changeSteps = (next: StepId[]) => {
    const valid = normalizeSteps(next);
    setSteps(valid);
    try {
      localStorage.setItem(STEPS_KEY, JSON.stringify(valid));
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
  };
  useEffect(() => () => {
    if (source) URL.revokeObjectURL(source.url);
  }, [source]);

  // The specialist agents re-audit on every edit, against what the document printed.
  const { totals, notes } = useMemo(
    () =>
      auditInvoice(
        header,
        lines.map(l => ({ description: l.description, quantity: toNumber(l.quantity), unit_price: toNumber(l.unit_price), taxable: l.taxable })),
        { stated, seen, ocr: Boolean(source?.ocr) },
      ),
    [header, lines, stated, seen, source?.ocr],
  );

  // What leaves the browser: masked by the privacy step when it is part of the procedure.
  const outgoing = useMemo(() => {
    const plainLines = totals.lines.map(({ description, quantity, unit_price, taxable }) => ({ description: description.trim(), quantity, unit_price, taxable }));
    return has('privacy') ? protectInvoice(header, plainLines) : { header, lines: plainLines, masked: [] };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- has() reads steps
  }, [header, totals, steps]);

  async function upload(file: File) {
    const kind: Source['kind'] | null = /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
      ? 'pdf'
      : /^image\//.test(file.type)
        ? 'image'
        : /\.(csv|txt)$/i.test(file.name)
          ? 'text'
          : null;
    if (!kind) return toast.error('صيغة غير مدعومة. ارفع PDF أو CSV أو صورة.');
    if (file.size > 10 * 1024 * 1024) return toast.error('الحد الأقصى لحجم الفاتورة 10 م.ب.');

    setReading(true);
    setPosted(null);
    setSeen(readSeen());
    try {
      let text = '';
      let note: string | undefined;
      let scanned = kind === 'image';
      if (kind === 'pdf') {
        const form = new FormData();
        form.append('file', file);
        const response = await fetch('/api/invoices/read', { method: 'POST', body: form });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body) throw new Error(typeof body?.error === 'string' ? body.error : 'تعذرت قراءة الفاتورة.');
        text = body.text;
        scanned = Boolean(body.scanned);
      } else if (kind === 'text') {
        text = await file.text();
      }

      if (scanned) {
        // Photos and scans: optical recognition in this browser; the file is not uploaded.
        setOcr({ label: 'تحميل محرك التعرّف الضوئي', percent: 0 });
        const { ocrImage, ocrPdf } = await import('@/lib/invoices/ocr');
        try {
          text = kind === 'pdf' ? (await ocrPdf(file, setOcr)).text : await ocrImage(file, setOcr);
        } catch {
          throw new Error('تعذر التعرّف على نص الفاتورة الممسوحة؛ أدخل البيانات بجانب الأصل.');
        }
        if (text.replace(/\s/g, '').length < 20) note = 'لم يُعثر على نص واضح في الصورة؛ جرّب صورة أوضح أو أدخل البيانات يدوياً.';
      }

      const read = readInvoiceText(text, file.name);
      setSource({ name: file.name, kind, url: URL.createObjectURL(file), text: kind === 'text' ? text.slice(0, 20000) : undefined, note, ocr: scanned });
      setView('original');
      setHeader(read.header);
      setLines(
        read.lines.length
          ? read.lines.map((l, i) => ({ key: i + 1, description: l.description, quantity: String(l.quantity), unit_price: String(l.unit_price), taxable: l.taxable }))
          : [{ key: 1, description: '', quantity: '1', unit_price: '0', taxable: true }],
      );
      setStated(read.stated);
      if (note) toast.warning(note);
      else toast.success(`قرأ مدقق استلام الفواتير${scanned ? ' بالتعرّف الضوئي' : ''} ${read.lines.length} ${read.lines.length === 1 ? 'بنداً' : 'بنود'} و${read.found.length} حقلاً من ${file.name}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذرت قراءة الفاتورة.');
    } finally {
      setReading(false);
      setOcr(null);
    }
  }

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
        body: JSON.stringify({ action: 'post', invoice: outgoing.header, lines: outgoing.lines }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) {
        const suffix = typeof body?.reference === 'string' ? ` (${body.reference})` : '';
        throw new Error((typeof body?.error === 'string' ? body.error : 'تعذر ترحيل الفاتورة.') + suffix);
      }
      setPosted(body);
      setReviewing(false);
      const key = invoiceKey(header);
      if (key) {
        try {
          localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(new Set([...readSeen(), key])).slice(-500)));
        } catch {
          // Private mode: the duplicate check falls back to the server's unique reference.
        }
      }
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
      <InvoiceSteps steps={steps} onChange={changeSteps} />

      {has('audit') ? (
        <AgentNotes notes={notes} reading={reading} ocr={ocr} />
      ) : (
        reading && (
          <NeuroCard className="lg:col-span-2" aria-live="polite">
            <NeuroPill tone="info">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              {ocr ? `${ocr.label} ${ocr.percent}%` : 'يقرأ مدقق استلام الفواتير الملف'}
            </NeuroPill>
          </NeuroCard>
        )
      )}

      {reviewing && (
        <InvoiceReviewDialog
          header={outgoing.header}
          totals={totals}
          notes={has('audit') ? notes : null}
          privacy={has('privacy')}
          masked={outgoing.masked}
          posting={posting}
          onConfirm={post}
          onClose={() => setReviewing(false)}
        />
      )}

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
          <NeuroButton tone="primary" onClick={() => (has('review') ? setReviewing(true) : post())} disabled={!canPost} className="ms-auto">
            {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : has('review') ? <ClipboardCheck className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {has('review') ? 'مراجعة قبل الترحيل' : 'ترحيل إلى دفتر الأستاذ'}
          </NeuroButton>
        </div>

        {has('privacy') && outgoing.masked.length > 0 && (
          <p className="flex items-start gap-2 text-xs text-mist">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-najem-cyan" aria-hidden />
            سيُخفي حارس الخصوصية {outgoing.masked.length === 1 ? 'قيمة واحدة' : `${outgoing.masked.length} قيم`} (رقم هوية أو آيبان) قبل الإرسال: {outgoing.masked.map(m => m.field).join('، ')}.
          </p>
        )}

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
        <div className="flex flex-wrap items-center gap-2">
          <FileText className="h-4 w-4 shrink-0" aria-hidden />
          <h2 className="me-auto truncate text-base font-bold">معاينة فاتورة المورد</h2>
          {has('upload') && (
            <NeuroButton tone="primary" onClick={() => fileInput.current?.click()} disabled={reading}>
              {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              رفع فاتورة
            </NeuroButton>
          )}
          <input
            ref={fileInput}
            type="file"
            accept={UPLOAD_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) upload(file);
              event.target.value = '';
            }}
          />
          {(!source || view === 'rebuilt') && (
            <>
              <NeuroButton onClick={() => setZoom(z => Math.max(70, z - 10))} aria-label="تصغير" className="h-9 w-9 px-0" disabled={zoom <= 70}>
                <Minus className="h-4 w-4" />
              </NeuroButton>
              <span className="w-12 text-center text-xs tabular-nums" dir="ltr">{zoom}%</span>
              <NeuroButton onClick={() => setZoom(z => Math.min(140, z + 10))} aria-label="تكبير" className="h-9 w-9 px-0" disabled={zoom >= 140}>
                <Plus className="h-4 w-4" />
              </NeuroButton>
            </>
          )}
        </div>

        {source ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-full bg-night/50 p-1 shadow-well" role="group" aria-label="طريقة العرض">
              {(['original', 'rebuilt'] as const).map(v => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan',
                    view === v ? 'bg-glass text-ink shadow-raised-sm' : 'text-mist hover:text-ink',
                  )}
                >
                  {v === 'original' ? 'الملف الأصلي' : 'كما قرأها الوكيل'}
                </button>
              ))}
            </div>
            <span className="min-w-0 flex-1 truncate text-xs text-mist" dir="auto" title={source.name}>{source.name}</span>
            <NeuroButton
              onClick={() => {
                setSource(null);
                setStated(null);
                setView('rebuilt');
              }}
              aria-label="إغلاق الملف المرفوع"
              className="h-8 w-8 px-0"
            >
              <X className="h-4 w-4" />
            </NeuroButton>
          </div>
        ) : has('upload') && (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault();
              const file = event.dataTransfer.files?.[0];
              if (file) upload(file);
            }}
            className="flex items-center gap-3 rounded-2xl border border-dashed border-white/15 px-4 py-3 text-start text-xs text-mist transition-colors hover:border-najem-cyan/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-najem-cyan"
          >
            <Upload className="h-5 w-5 shrink-0 text-najem-cyan" aria-hidden />
            <span className="min-w-0 flex-1">اسحب فاتورة المورد هنا أو اضغط للرفع. يقرأ مدقق استلام الفواتير ملفات PDF وCSV والصور والفواتير الممسوحة ضوئياً ويملأ البنود، ثم يبدي الوكلاء ملاحظاتهم. تُقرأ الصور داخل متصفحك ولا تُرفع.</span>
          </button>
        )}

        {source && view === 'original' ? (
          <div className="relative overflow-hidden rounded-2xl shadow-well">
            {source.kind === 'pdf' && <iframe src={source.url} title={`الفاتورة الأصلية: ${source.name}`} className="h-[calc(100dvh-16rem)] min-h-[28rem] w-full bg-white" />}
            {source.kind === 'image' && (
              // eslint-disable-next-line @next/next/no-img-element -- a local blob, not a remote image
              <img src={source.url} alt={`الفاتورة الأصلية: ${source.name}`} className="mx-auto max-h-[calc(100dvh-16rem)] w-auto" />
            )}
            {source.kind === 'text' && (
              <pre className="scrollbar-thin relative max-h-[calc(100dvh-16rem)] overflow-auto whitespace-pre-wrap p-4 font-mono text-xs leading-6" dir="auto">{source.text}</pre>
            )}
          </div>
        ) : (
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
        )}
      </NeuroCard>
    </div>
  );
}

const SEVERITY = {
  error: { icon: XCircle, tone: 'text-red-300', label: 'يحتاج تصحيحاً' },
  warning: { icon: AlertTriangle, tone: 'text-amber-300', label: 'للمراجعة' },
  ok: { icon: CheckCircle2, tone: 'text-emerald-300', label: 'سليم' },
} as const;

/** The audit notes, one row per finding, signed by the agent that made it. */
function AgentNotes({ notes, reading, ocr }: { notes: AuditNote[]; reading: boolean; ocr: OcrProgress | null }) {
  const order = { error: 0, warning: 1, ok: 2 };
  const sorted = [...notes].sort((a, b) => order[a.severity] - order[b.severity]);
  const errors = notes.filter(n => n.severity === 'error').length;
  const warnings = notes.filter(n => n.severity === 'warning').length;

  return (
    <NeuroCard className="flex min-w-0 flex-col gap-4 lg:col-span-2" aria-live="polite" aria-busy={reading}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-base font-bold">ملاحظات الوكلاء المختصين</h2>
        {reading ? (
          <NeuroPill tone="info">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            {ocr ? (
              <span>
                {ocr.label} <span className="tabular-nums" dir="ltr">{ocr.percent}%</span>
              </span>
            ) : (
              'يقرأ مدقق استلام الفواتير الملف'
            )}
          </NeuroPill>
        ) : (
          <>
            {errors > 0 && <NeuroPill tone="danger"><span className="tabular-nums">{errors}</span> تحتاج تصحيحاً</NeuroPill>}
            {warnings > 0 && <NeuroPill tone="warning"><span className="tabular-nums">{warnings}</span> للمراجعة</NeuroPill>}
            {!errors && !warnings && <NeuroPill tone="success">الفاتورة سليمة</NeuroPill>}
          </>
        )}
      </div>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2">
        {sorted.map((note, i) => {
          const { icon: Icon, tone, label } = SEVERITY[note.severity];
          const agent = findAgent(note.agent);
          return (
            <li key={`${note.agent}-${i}`} className="flex min-w-0 items-start gap-3 rounded-2xl p-3 shadow-raised-sm">
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', tone)} aria-label={label} />
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-6">{note.text}</p>
                <p className="mt-1 flex items-center gap-2 text-[11px] text-mist">
                  <span className="min-w-0 truncate">{agent?.name_ar ?? note.agent}</span>
                  <span className="shrink-0 font-mono" dir="ltr">{note.agent}</span>
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </NeuroCard>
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
