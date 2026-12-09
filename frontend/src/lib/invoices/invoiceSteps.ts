/**
 * The invoice procedure, step by step. Optional steps can be removed and added
 * back by the user; the decision gate and the ledger posting stay, because the
 * server enforces them whatever the page does.
 */
import { tr, type Locale } from '../i18n';
import { maskSensitive } from '../privacy/mask';
import type { InvoiceHeader, InvoiceLine } from '../../types/automation';

export type StepId = 'upload' | 'privacy' | 'audit' | 'review' | 'gate' | 'post';

export type InvoiceStep = {
  id: StepId;
  title: string;
  detail: string;
  title_en: string;
  detail_en: string;
  agent?: string;
  locked?: boolean;
};

export const INVOICE_STEPS: InvoiceStep[] = [
  {
    id: 'upload',
    title: 'رفع الفاتورة وقراءتها',
    detail: 'PDF أو CSV أو صورة تُقرأ وتملأ البيانات',
    title_en: 'Upload and read the invoice',
    detail_en: 'A PDF, CSV or image is read and fills in the data',
    agent: 'FIN-001',
  },
  {
    id: 'privacy',
    title: 'حماية رقم الهوية والآيبان',
    detail: 'إخفاؤهما قبل خروج البيانات من المتصفح',
    title_en: 'Protect Emirates ID and IBAN',
    detail_en: 'Masked before the data leaves the browser',
    agent: 'OPS-003',
  },
  {
    id: 'audit',
    title: 'تدقيق الوكلاء المختصين',
    detail: 'الرقم الضريبي والضريبة والتكرار وأمر الشراء',
    title_en: 'Specialist agent audit',
    detail_en: 'TRN, VAT, duplicates and purchase order',
  },
  {
    id: 'review',
    title: 'المراجعة قبل الترحيل',
    detail: 'ملخص للتأكيد قبل الإرسال',
    title_en: 'Review before posting',
    detail_en: 'A summary to confirm before sending',
  },
  {
    id: 'gate',
    title: 'بوابة القرار',
    detail: 'ما يتجاوز الحد يُصعّد للإدارة عبر واتساب',
    title_en: 'Decision gate',
    detail_en: 'Anything over the limit goes to management on WhatsApp',
    agent: 'OPS-004',
    locked: true,
  },
  {
    id: 'post',
    title: 'الترحيل إلى دفتر الأستاذ',
    detail: 'قيد مدين ودائن متوازن',
    title_en: 'Post to the general ledger',
    detail_en: 'A balanced debit and credit entry',
    agent: 'FIN-009',
    locked: true,
  },
];

/** The step's title and detail in the page's language. */
export function stepText(step: InvoiceStep, locale: Locale): { title: string; detail: string } {
  return locale === 'en' ? { title: step.title_en, detail: step.detail_en } : { title: step.title, detail: step.detail };
}

export const DEFAULT_STEPS: StepId[] = INVOICE_STEPS.map(s => s.id);

/** Saved choice → a valid, ordered list that always keeps the locked steps. */
export function normalizeSteps(saved: unknown): StepId[] {
  const chosen = new Set(Array.isArray(saved) ? saved : DEFAULT_STEPS);
  return INVOICE_STEPS.filter(s => s.locked || chosen.has(s.id)).map(s => s.id);
}

export type MaskedField = { field: string; before: string; after: string };

/**
 * The fields the server stores as text, masked the same way the server does
 * (Emirates ID keeps 784 and its check digit, an IBAN keeps "AE"). The TRN is
 * a 15-digit tax number, not personal data, and is sent as it is.
 * `locale` only picks the language of the field names shown to the user.
 */
export function protectInvoice(header: InvoiceHeader, lines: InvoiceLine[], locale: Locale = 'ar') {
  const masked: MaskedField[] = [];
  const guard = (field: string, value: string) => {
    const after = maskSensitive(value);
    if (after !== value) masked.push({ field, before: value, after });
    return after;
  };
  return {
    header: {
      ...header,
      supplier_name: guard(tr(locale, 'اسم المورد', 'Supplier name'), header.supplier_name),
      invoice_number: guard(tr(locale, 'رقم الفاتورة', 'Invoice number'), header.invoice_number),
      po_reference: guard(tr(locale, 'مرجع أمر الشراء', 'PO reference'), header.po_reference),
      ...(header.notes ? { notes: guard(tr(locale, 'الملاحظات', 'Notes'), header.notes) } : {}),
    },
    lines: lines.map((line, i) => ({ ...line, description: guard(tr(locale, `وصف البند ${i + 1}`, `Line ${i + 1} description`), line.description) })),
    masked,
  };
}
