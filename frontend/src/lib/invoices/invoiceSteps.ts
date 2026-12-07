/**
 * The invoice procedure, step by step. Optional steps can be removed and added
 * back by the user; the decision gate and the ledger posting stay, because the
 * server enforces them whatever the page does.
 */
import { maskSensitive } from '../privacy/mask';
import type { InvoiceHeader, InvoiceLine } from '../../types/automation';

export type StepId = 'upload' | 'privacy' | 'audit' | 'review' | 'gate' | 'post';

export type InvoiceStep = { id: StepId; title: string; detail: string; agent?: string; locked?: boolean };

export const INVOICE_STEPS: InvoiceStep[] = [
  { id: 'upload', title: 'رفع الفاتورة وقراءتها', detail: 'PDF أو CSV أو صورة تُقرأ وتملأ البيانات', agent: 'FIN-001' },
  { id: 'privacy', title: 'حماية رقم الهوية والآيبان', detail: 'إخفاؤهما قبل خروج البيانات من المتصفح', agent: 'OPS-003' },
  { id: 'audit', title: 'تدقيق الوكلاء المختصين', detail: 'الرقم الضريبي والضريبة والتكرار وأمر الشراء' },
  { id: 'review', title: 'المراجعة قبل الترحيل', detail: 'ملخص للتأكيد قبل الإرسال' },
  { id: 'gate', title: 'بوابة القرار', detail: 'ما يتجاوز الحد يُصعّد للإدارة عبر واتساب', agent: 'OPS-004', locked: true },
  { id: 'post', title: 'الترحيل إلى دفتر الأستاذ', detail: 'قيد مدين ودائن متوازن', agent: 'FIN-009', locked: true },
];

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
 */
export function protectInvoice(header: InvoiceHeader, lines: InvoiceLine[]) {
  const masked: MaskedField[] = [];
  const guard = (field: string, value: string) => {
    const after = maskSensitive(value);
    if (after !== value) masked.push({ field, before: value, after });
    return after;
  };
  return {
    header: {
      ...header,
      supplier_name: guard('اسم المورد', header.supplier_name),
      invoice_number: guard('رقم الفاتورة', header.invoice_number),
      po_reference: guard('مرجع أمر الشراء', header.po_reference),
      ...(header.notes ? { notes: guard('الملاحظات', header.notes) } : {}),
    },
    lines: lines.map((line, i) => ({ ...line, description: guard(`وصف البند ${i + 1}`, line.description) })),
    masked,
  };
}
