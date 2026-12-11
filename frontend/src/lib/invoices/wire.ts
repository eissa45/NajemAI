import { z } from 'zod';
import { MAX_QUANTITY, MAX_UNIT_PRICE } from '@/lib/invoices/invoiceMath';

/** What the browser may send for an invoice: shared by posting a new one and sending an edited one again. */
export const invoiceLine = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.number().min(0).max(MAX_QUANTITY),
  unit_price: z.number().min(0).max(MAX_UNIT_PRICE),
  taxable: z.boolean(),
}).strict();

export const invoiceHeader = z.object({
  supplier_name: z.string().trim().min(1).max(255),
  supplier_trn: z.string().regex(/^\d{15}$/),
  invoice_number: z.string().trim().min(1).max(64),
  invoice_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')).optional(),
  po_reference: z.string().max(64).optional(),
  notes: z.string().max(2000).optional(),
}).strict();

export const INVALID_INVOICE = 'يرجى مراجعة بيانات الفاتورة: الوصف والكمية والسعر، والرقم الضريبي من 15 رقماً.';

/** A Najem invoice reference, as the server issues it. */
export const isReference = (value: string) => /^NJM-\d{8}-\d{6}$/.test(value);

/** The header as the server expects it: an empty date is null. */
export function headerForServer(header: z.infer<typeof invoiceHeader>) {
  const { invoice_date, ...rest } = header;
  return { ...rest, invoice_date: invoice_date || null };
}
