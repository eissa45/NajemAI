/**
 * Reads an uploaded supplier invoice (its extracted text) into the audit form,
 * and the specialist agents' audit notes on the result.
 *
 * Pure functions: the PDF text comes from /api/invoices/read, CSV and text
 * files are read in the browser. Nothing here guesses: a field that is not
 * found stays empty and the intake agent says so.
 */
import { calculateInvoice, DEFAULT_THRESHOLD_AED, formatAed, VAT_RATE_PERCENT } from './invoiceMath';
import type { InvoiceHeader, InvoiceLine, InvoiceTotals } from '../../types/automation';

export type ReadInvoice = {
  header: InvoiceHeader;
  lines: InvoiceLine[];
  /** Amounts printed on the document, to check against the recalculation. */
  stated: { subtotal: number | null; vat: number | null; total: number | null };
  /** Fields the reader filled from the document. */
  found: (keyof InvoiceHeader | 'lines' | 'subtotal' | 'vat' | 'total')[];
};

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;

/** Arabic-Indic digits, Arabic separators and odd spaces → plain ASCII forms. */
export function normalizeDigits(text: string): string {
  return text
    .replace(ARABIC_DIGITS, d => String(Math.max('٠١٢٣٤٥٦٧٨٩'.indexOf(d), '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))))
    .replace(/٫/g, '.')
    .replace(/[٬،](?=\d{3}\b)/g, ',')
    .replace(/[   ‎‏؜]/g, ' ');
}

const amount = (raw: string) => {
  const n = Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

const AMOUNT = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;

/** The number printed after the last of the labels on one line, e.g. "VAT 5%: 2,142.86". */
function labelled(lines: string[], labels: RegExp, skip?: RegExp): number | null {
  for (const line of [...lines].reverse()) {
    if (!labels.test(line) || (skip && skip.test(line))) continue;
    const numbers = Array.from(line.replace(/\d+(?:\.\d+)?\s*%|%\s*\d+(?:\.\d+)?/g, ' ').matchAll(new RegExp(AMOUNT, 'g')), m => amount(m[1])).filter((n): n is number => n !== null);
    if (numbers.length) return numbers[numbers.length - 1];
  }
  return null;
}

function toIsoDate(text: string): string {
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return '';
}

const NUMBER_TOKEN = new RegExp(`^${AMOUNT}$`);
const TOTALS_WORDS = /(sub\s*total|total|vat|tax|amount due|balance|المجموع|الإجمالي|الاجمالي|الضريبة|ضريبة|المستحق|الصافي)/i;

/**
 * One line item from "description qty price net [vat] [total]". Tries 5, 4 then 3
 * trailing numbers and keeps the first split where qty × price ≈ net, so a number
 * inside the description ("مقاس 200") is not taken for the quantity.
 */
function readRow(description: string[], numbers: string[]): InvoiceLine | null {
  for (const take of [5, 4, 3]) {
    if (numbers.length < take) continue;
    const head = numbers.slice(0, numbers.length - take);
    const [q, p, net, vat] = numbers.slice(numbers.length - take).map(n => amount(n) ?? NaN);
    if (!(q > 0) || !(p >= 0) || !(net >= 0)) continue;
    if (Math.abs(q * p - net) > Math.max(0.05, net * 0.001)) continue;
    const words = [...description, ...head].join(' ').replace(/^\s*\d+[.)-]?\s+/, '').trim();
    if (!/[A-Za-z؀-ۿ]/.test(words)) continue;
    return { description: words.slice(0, 500), quantity: q, unit_price: p, taxable: take === 3 ? true : vat > 0 };
  }
  return null;
}

function readLines(rows: string[]): InvoiceLine[] {
  const out: InvoiceLine[] = [];
  for (const row of rows) {
    if (TOTALS_WORDS.test(row)) continue;
    const tokens = row.split(' ');
    let end = tokens.length;
    while (end > 0 && NUMBER_TOKEN.test(tokens[end - 1])) end--;
    // Numbers after the description, or before it (right-to-left PDFs come out
    // mirrored); either way the columns may be in reading or in visual order.
    let start = 0;
    while (start < tokens.length && NUMBER_TOKEN.test(tokens[start])) start++;
    const after = tokens.slice(end);
    const before = tokens.slice(0, start);
    const line =
      readRow(tokens.slice(0, end), after) ??
      readRow(tokens.slice(0, end), [...after].reverse()) ??
      readRow(tokens.slice(start), [...before].reverse()) ??
      readRow(tokens.slice(start), before);
    if (line) out.push(line);
  }
  return out;
}

/** CSV with a header row naming description / quantity / unit price (Arabic or English). */
function readCsv(text: string): InvoiceLine[] | null {
  const rows = text.split(/\r?\n/).map(r => r.split(/[,;\t]/).map(c => c.trim().replace(/^"|"$/g, ''))).filter(r => r.some(Boolean));
  if (rows.length < 2) return null;
  const head = rows[0].map(h => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex(h => re.test(h));
  const d = col(/desc|item|البيان|الوصف|البند/);
  const q = col(/qty|quantity|الكمية/);
  const p = col(/price|rate|السعر/);
  const t = col(/taxable|vat|خاضع/);
  if (d < 0 || q < 0 || p < 0) return null;
  return rows.slice(1).flatMap(r => {
    const quantity = Number(r[q]);
    const unitPrice = amount(r[p] ?? '');
    if (!r[d] || !Number.isFinite(quantity) || unitPrice === null) return [];
    const taxable = t < 0 ? true : !/^(0|no|false|لا|معفى)$/i.test(r[t] ?? '');
    return [{ description: r[d].slice(0, 500), quantity, unit_price: unitPrice, taxable }];
  });
}

export function readInvoiceText(raw: string, fileName = ''): ReadInvoice {
  const text = normalizeDigits(raw);
  const rows = text
    .split(/\r?\n/)
    // OCR glues Arabic words to the number beside them ("حديدية30,000.00").
    .map(r => r.replace(/([؀-ۿ])(\d)/g, '$1 $2').replace(/(\d)([؀-ۿ])/g, '$1 $2').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const found: ReadInvoice['found'] = [];

  const csvLines = /\.(csv|tsv)$/i.test(fileName) ? readCsv(text) : null;
  const lines = csvLines ?? readLines(rows);
  if (lines.length) found.push('lines');

  // TRN: 15 digits, preferably on a line that says so; UAE numbers start with 100.
  const trnLine = rows.find(r => /(trn|tax registration|vat reg|الرقم الضريبي|رقم التسجيل الضريبي)/i.test(r) && /\d{15}/.test(r.replace(/[\s-]/g, '')));
  const trnSource = (trnLine ?? text).replace(/(\d)[\s-](?=\d)/g, '$1');
  const trn = trnSource.match(/(?<!\d)(100\d{12})(?!\d)/)?.[1] ?? trnSource.match(/(?<!\d)(\d{15})(?!\d)/)?.[1] ?? '';
  if (trn) found.push('supplier_trn');

  const invoiceNumber =
    text.match(/(?:invoice\s*(?:no\.?|number|#)|inv\s*#|رقم الفاتورة)\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{1,63})/i)?.[1]?.replace(/[.]$/, '') ?? '';
  if (invoiceNumber) found.push('invoice_number');

  const dateLine = rows.find(r => /(invoice date|date|تاريخ الفاتورة|التاريخ)/i.test(r) && toIsoDate(r));
  const invoiceDate = toIsoDate(dateLine ?? text);
  if (invoiceDate) found.push('invoice_date');

  const po = text.match(/(?:\bp\.?o\.?\s*(?:no\.?|number|#|ref(?:erence)?)?|purchase order|أمر الشراء|امر الشراء)\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9\-/_]{1,63})/i)?.[1] ?? '';
  if (po) found.push('po_reference');

  const supplierLine =
    rows.find(r => /^(supplier|vendor|from|seller|المورد|اسم المورد|من)\s*[:：]/i.test(r))?.replace(/^[^:：]+[:：]\s*/, '') ??
    // Otherwise the first line of words, without the document title printed beside it.
    rows
      .map(r => r.replace(/(tax invoice|invoice tax|invoice|فاتورة ضريبية|فاتورة)/gi, ' ').replace(/\s+/g, ' ').trim())
      .find(r => !/\d{4,}/.test(r) && !/(description|qty|quantity|البيان|الكمية|الوصف|date|تاريخ)/i.test(r) && /[A-Za-z؀-ۿ]{3}/.test(r));
  const supplierName = (supplierLine ?? '').slice(0, 255);
  if (supplierName) found.push('supplier_name');

  const subtotal = labelled(rows, /(sub\s*total|total before|excluding vat|net amount|المجموع قبل|الإجمالي قبل|الاجمالي قبل|المجموع الفرعي|الصافي)/i);
  const vat = labelled(rows, /(vat|value added tax|ضريبة القيمة المضافة|الضريبة)/i, /(incl|including|شامل|reg|trn|registration|رقم|قبل)/i);
  const total = labelled(rows, /(grand total|total amount|amount due|total due|total \(?aed|الإجمالي المستحق|الاجمالي المستحق|المبلغ المستحق|الإجمالي شامل|الاجمالي شامل|^total\b|^الإجمالي)/i, /(sub\s*total|before|excluding|قبل)/i);
  if (subtotal !== null) found.push('subtotal');
  if (vat !== null) found.push('vat');
  if (total !== null) found.push('total');

  return {
    header: { supplier_name: supplierName, supplier_trn: trn, invoice_number: invoiceNumber, invoice_date: invoiceDate, po_reference: po },
    lines,
    stated: { subtotal, vat, total },
    found,
  };
}

export type AuditSeverity = 'ok' | 'warning' | 'error';
export type AuditNote = { agent: string; severity: AuditSeverity; text: string };

const off = (a: number, b: number) => Math.abs(a - b) > 0.05;

/**
 * Notes from the specialist agents: intake (FIN-001), TRN (FIN-004), VAT (FIN-002),
 * duplicates (FIN-025), PO match (FIN-007) and the decision gate (OPS-004).
 */
export function auditInvoice(
  header: InvoiceHeader,
  lines: InvoiceLine[],
  options: { stated?: ReadInvoice['stated'] | null; seen?: string[]; today?: string; thresholdAed?: number; ocr?: boolean } = {},
): { totals: InvoiceTotals; notes: AuditNote[] } {
  const totals = calculateInvoice(lines, options.thresholdAed ?? DEFAULT_THRESHOLD_AED);
  const notes: AuditNote[] = [];
  const add = (agent: string, severity: AuditSeverity, text: string) => notes.push({ agent, severity, text });
  const today = options.today ?? new Date().toISOString().slice(0, 10);

  // FIN-001 intake
  const missing = [
    !header.supplier_name.trim() && 'اسم المورد',
    !header.invoice_number.trim() && 'رقم الفاتورة',
    !header.invoice_date && 'تاريخ الفاتورة',
  ].filter(Boolean);
  if (missing.length) add('FIN-001', 'error', `بيانات ناقصة في الفاتورة: ${missing.join('، ')}.`);
  if (!lines.length || lines.some(l => !l.description.trim())) add('FIN-001', 'error', 'يوجد بند بلا وصف أو لا توجد بنود.');
  if (lines.some(l => l.quantity <= 0 || l.unit_price <= 0)) add('FIN-001', 'warning', 'يوجد بند بكمية أو سعر صفري؛ تأكد أنه ليس خطأ في القراءة.');
  if (header.invoice_date && header.invoice_date > today) add('FIN-001', 'error', `تاريخ الفاتورة ${header.invoice_date} في المستقبل.`);
  else if (header.invoice_date) {
    const days = (Date.parse(today) - Date.parse(header.invoice_date)) / 86_400_000;
    if (days > 365) add('FIN-001', 'warning', `الفاتورة أقدم من سنة (${Math.floor(days)} يوماً)؛ راجع مدة استرداد ضريبة المدخلات.`);
  }
  if (options.ocr) add('FIN-001', 'warning', 'قُرئت الفاتورة بالتعرّف الضوئي؛ طابق الأرقام والرقم الضريبي مع الأصل قبل الترحيل.');
  if (!missing.length && lines.length && !notes.some(n => n.agent === 'FIN-001' && n.severity !== 'warning')) add('FIN-001', 'ok', `بيانات الفاتورة مكتملة، ${lines.length} ${lines.length === 1 ? 'بند' : 'بنود'}.`);

  // FIN-004 TRN
  if (!header.supplier_trn) add('FIN-004', 'error', 'لا يوجد رقم ضريبي للمورد؛ لا يمكن استرداد ضريبة المدخلات بدونه.');
  else if (!/^\d{15}$/.test(header.supplier_trn)) add('FIN-004', 'error', `الرقم الضريبي ${header.supplier_trn} ليس 15 رقماً.`);
  else if (!header.supplier_trn.startsWith('100')) add('FIN-004', 'warning', 'الرقم الضريبي لا يبدأ بـ 100 كما هي أرقام التسجيل في الدولة؛ تحقق منه في بوابة الهيئة الاتحادية للضرائب.');
  else add('FIN-004', 'ok', 'صيغة الرقم الضريبي صحيحة (15 رقماً).');

  // FIN-002 VAT, against the amounts printed on the document
  const stated = options.stated;
  if (stated?.subtotal != null && off(stated.subtotal, totals.subtotal))
    add('FIN-002', 'error', `المجموع المطبوع ${formatAed(stated.subtotal)} لا يساوي مجموع البنود ${formatAed(totals.subtotal)}.`);
  if (stated?.vat != null && off(stated.vat, totals.vat_total))
    add('FIN-002', 'error', `الضريبة المطبوعة ${formatAed(stated.vat)} والصحيحة بنسبة ${VAT_RATE_PERCENT}% هي ${formatAed(totals.vat_total)} (الفرق ${formatAed(Math.abs(stated.vat - totals.vat_total))}).`);
  if (stated?.total != null && off(stated.total, totals.grand_total))
    add('FIN-002', 'error', `الإجمالي المطبوع ${formatAed(stated.total)} والصحيح ${formatAed(totals.grand_total)} درهم.`);
  if (!notes.some(n => n.agent === 'FIN-002')) {
    add('FIN-002', 'ok', stated && (stated.vat != null || stated.total != null)
      ? `الضريبة ${formatAed(totals.vat_total)} والإجمالي ${formatAed(totals.grand_total)} مطابقان للمطبوع على الفاتورة.`
      : `الضريبة المحتسبة ${formatAed(totals.vat_total)} درهم بنسبة ${VAT_RATE_PERCENT}%.`);
  }
  if (lines.length && lines.every(l => !l.taxable)) add('FIN-002', 'warning', 'كل البنود معفاة؛ تأكد أن التوريد معفى أو بنسبة صفر فعلاً.');

  // FIN-025 duplicates
  const key = invoiceKey(header);
  if (key && options.seen?.includes(key)) add('FIN-025', 'error', `الفاتورة ${header.invoice_number} من هذا المورد دُققت أو رُحّلت من قبل؛ احتمال دفع مكرر.`);
  else if (key) add('FIN-025', 'ok', 'لم تُرحّل هذه الفاتورة من قبل.');

  // FIN-007 three-way match
  if (!header.po_reference?.trim()) add('FIN-007', 'warning', 'لا يوجد مرجع أمر شراء؛ لا يمكن إجراء المطابقة الثلاثية.');
  else add('FIN-007', 'ok', `جاهزة للمطابقة الثلاثية مع أمر الشراء ${header.po_reference}.`);

  // OPS-004 decision gate
  add(
    'OPS-004',
    totals.decision === 'AUTO_PASS' ? 'ok' : 'warning',
    totals.decision === 'AUTO_PASS'
      ? totals.threshold_aed === 0
        ? `الإجمالي ${formatAed(totals.grand_total)} يُعتمد تلقائياً؛ لا سقف للاعتماد.`
        : `الإجمالي ${formatAed(totals.grand_total)} ضمن حد الاعتماد التلقائي (${formatAed(totals.threshold_aed)}).`
      : `الإجمالي ${formatAed(totals.grand_total)} يتجاوز ${formatAed(totals.threshold_aed)}؛ تُصعّد للإدارة عبر واتساب قبل الترحيل.`,
  );

  return { totals, notes };
}

/** Supplier TRN + invoice number, the key the duplicate check uses. */
export function invoiceKey(header: InvoiceHeader): string | null {
  const number = header.invoice_number.trim().toUpperCase();
  return number && header.supplier_trn ? `${header.supplier_trn}:${number}` : null;
}
