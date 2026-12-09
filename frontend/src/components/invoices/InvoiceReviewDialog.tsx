'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Send, ShieldCheck, ShieldOff, X, XCircle } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { findAgent } from '@/lib/agents/catalog';
import { formatAed } from '@/lib/invoices/invoiceMath';
import type { AuditNote } from '@/lib/invoices/invoiceReader';
import type { MaskedField } from '@/lib/invoices/invoiceSteps';
import { useLocale, useT } from '@/lib/useT';
import type { InvoiceHeader, InvoiceTotals } from '@/types/automation';

/** The last look before posting: what will be sent, what the agents found, what was masked. */
export function InvoiceReviewDialog({
  header,
  totals,
  notes,
  privacy,
  masked,
  posting,
  onConfirm,
  onClose,
}: {
  header: InvoiceHeader;
  totals: InvoiceTotals;
  notes: AuditNote[] | null;
  privacy: boolean;
  masked: MaskedField[];
  posting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const errors = notes?.filter(n => n.severity === 'error') ?? [];
  const warnings = notes?.filter(n => n.severity === 'warning') ?? [];
  const escalate = totals.decision !== 'AUTO_PASS';

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && !posting && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, posting]);

  const rows: [string, string][] = [
    [t('المورد', 'Supplier'), header.supplier_name || '—'],
    [t('الرقم الضريبي', 'TRN'), header.supplier_trn || '—'],
    [t('رقم الفاتورة', 'Invoice number'), header.invoice_number || '—'],
    [t('التاريخ', 'Date'), header.invoice_date || '—'],
    [t('أمر الشراء', 'Purchase order'), header.po_reference || '—'],
    [t('عدد البنود', 'Lines'), String(totals.lines.length)],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-night/75 p-4 backdrop-blur-sm" onClick={() => !posting && onClose()}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-title"
        dir={locale === 'en' ? 'ltr' : 'rtl'}
        lang={locale}
        className="w-full max-w-2xl outline-none"
        onClick={event => event.stopPropagation()}
      >
        <NeuroCard className="scrollbar-thin relative flex max-h-[calc(100dvh-2rem)] flex-col gap-5 overflow-y-auto bg-abyss">
          <div className="flex items-center gap-2">
            <h2 id="review-title" className="me-auto text-lg font-bold">{t('مراجعة الفاتورة قبل الترحيل', 'Review the invoice before posting')}</h2>
            <NeuroButton onClick={onClose} disabled={posting} aria-label={t('إغلاق', 'Close')} className="h-9 w-9 px-0">
              <X className="h-4 w-4" />
            </NeuroButton>
          </div>

          <dl className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label} className="flex min-w-0 items-baseline gap-3">
                <dt className="shrink-0 text-mist">{label}</dt>
                <dd className="min-w-0 flex-1 truncate text-end font-medium" dir="auto">{value}</dd>
              </div>
            ))}
          </dl>

          <NeuroCard inset className="flex flex-col gap-2 p-4 text-sm">
            <Amount label={t('المجموع قبل الضريبة', 'Subtotal before VAT')} value={totals.subtotal} />
            <Amount label={t('ضريبة القيمة المضافة (5%)', 'VAT (5%)')} value={totals.vat_total} />
            <Amount label={t('الإجمالي المستحق', 'Total due')} value={totals.grand_total} strong />
          </NeuroCard>

          <p className="flex items-start gap-2 text-sm">
            {escalate ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden /> : <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" aria-hidden />}
            {escalate
              ? t(
                  `الإجمالي يتجاوز ${formatAed(totals.threshold_aed)} درهم: تُحفظ الفاتورة بانتظار اعتماد الإدارة ويُرسل طلب واتساب، ولا تُرحّل قبل الاعتماد.`,
                  `The total is over AED ${formatAed(totals.threshold_aed)}: the invoice is saved for management approval, a WhatsApp request is sent, and it is not posted until approved.`,
                )
              : totals.threshold_aed === 0
                ? t('لا سقف للاعتماد: تُرحّل مباشرة إلى دفتر الأستاذ.', 'No approval limit: it is posted straight to the general ledger.')
                : t(
                    `ضمن حد الاعتماد التلقائي (${formatAed(totals.threshold_aed)} درهم): تُرحّل مباشرة إلى دفتر الأستاذ.`,
                    `Within the auto-approval limit (AED ${formatAed(totals.threshold_aed)}): it is posted straight to the general ledger.`,
                  )}
          </p>

          <section className="flex flex-col gap-2" aria-label={t('حماية البيانات', 'Data protection')}>
            <p className="flex items-start gap-2 text-sm">
              {privacy ? <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden /> : <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-mist" aria-hidden />}
              {privacy
                ? masked.length
                  ? t(
                      `أخفى حارس الخصوصية ${masked.length === 1 ? 'قيمة واحدة' : `${masked.length} قيم`} قبل الإرسال:`,
                      `The privacy guard masked ${masked.length === 1 ? 'one value' : `${masked.length} values`} before sending:`,
                    )
                  : t('لا يوجد رقم هوية أو آيبان في البيانات المرسلة.', 'No Emirates ID or IBAN in the data being sent.')
                : t(
                    'خطوة حماية رقم الهوية والآيبان غير مفعّلة: تُرسل البيانات كما هي، ويُخفيها الخادم عند الحفظ.',
                    'The Emirates ID and IBAN protection step is off: the data is sent as it is, and the server masks it when saving.',
                  )}
            </p>
            {privacy && masked.length > 0 && (
              <ul className="flex flex-col gap-1 ps-6 text-xs">
                {masked.map(m => (
                  <li key={m.field} className="flex min-w-0 flex-wrap items-baseline gap-2">
                    <span className="text-mist">{m.field}</span>
                    <span className="min-w-0 truncate font-mono" dir="ltr">{m.after}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {notes && (errors.length > 0 || warnings.length > 0) && (
            <section className="flex flex-col gap-2" aria-label={t('ملاحظات الوكلاء', 'Agent notes')}>
              <h3 className="text-sm font-bold">{t('ملاحظات الوكلاء', 'Agent notes')}</h3>
              <ul className="flex flex-col gap-1.5">
                {[...errors, ...warnings].map((note, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    {note.severity === 'error' ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" aria-label={t('يحتاج تصحيحاً', 'Needs fixing')} /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-label={t('للمراجعة', 'To review')} />}
                    <span className="min-w-0 flex-1">
                      {note.text} <span className="text-xs text-mist">— {(locale === 'en' ? findAgent(note.agent)?.name_en : findAgent(note.agent)?.name_ar) ?? note.agent}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!notes && (
            <p className="text-xs text-mist">
              {t('خطوة تدقيق الوكلاء غير مفعّلة؛ لم تُفحص الفاتورة قبل الترحيل.', 'The agent audit step is off; the invoice was not checked before posting.')}
            </p>
          )}

          {errors.length > 0 && (
            <label className="flex items-start gap-3 rounded-2xl p-3 text-sm shadow-well">
              <input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-accent" />
              <span>
                {t(
                  `اطلعت على ${errors.length === 1 ? 'الملاحظة التي تحتاج تصحيحاً' : `${errors.length} ملاحظات تحتاج تصحيحاً`} وأرغب في الترحيل رغم ذلك.`,
                  `I have read ${errors.length === 1 ? 'the note that needs fixing' : `the ${errors.length} notes that need fixing`} and want to post anyway.`,
                )}
              </span>
            </label>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {errors.length > 0 && <NeuroPill tone="danger"><span className="tabular-nums">{errors.length}</span> {t('تحتاج تصحيحاً', 'need fixing')}</NeuroPill>}
            <NeuroButton onClick={onClose} disabled={posting} className="ms-auto">{t('رجوع للتعديل', 'Back to editing')}</NeuroButton>
            <NeuroButton tone="primary" onClick={onConfirm} disabled={posting || (errors.length > 0 && !acknowledged)}>
              {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {escalate ? t('تأكيد وإرسال للاعتماد', 'Confirm and send for approval') : t('تأكيد الترحيل', 'Confirm posting')}
            </NeuroButton>
          </div>
        </NeuroCard>
      </div>
    </div>
  );
}

function Amount({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={strong ? 'flex items-baseline gap-3 text-base font-bold' : 'flex items-baseline gap-3'}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="shrink-0 whitespace-nowrap tabular-nums" dir="ltr">{formatAed(value)}</span>
    </div>
  );
}
