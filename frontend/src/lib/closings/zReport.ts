/**
 * Reads the figures of a till's end-of-day report (a "Z report") from its text: the photo is read
 * in the browser (see lib/invoices/ocr.ts), and the figures only fill the «إقفال اليوم» form for
 * the person to check and save. Nothing here is sent anywhere.
 *
 * Z reports differ from one point of sale to the next, so each figure is looked for under the
 * labels tills commonly print, in Arabic and English, strongest label first.
 */
import { normalizeDigits } from '../invoices/invoiceReader';

export type ZField = 'total' | 'net' | 'vat' | 'orders' | 'cash' | 'card';

export type ZReport = {
  /** YYYY-MM-DD, when the report prints a date. */
  date?: string;
  total?: number;
  net?: number;
  vat?: number;
  orders?: number;
  cash?: number;
  card?: number;
  /** Fields read from the text, in the order above. */
  found: ZField[];
  /** Arabic and English notes for the person, e.g. figures that do not add up. */
  warnings: [string, string][];
};

/** Words that mean a line is not the day's sales: refunds, discounts, voids and the like. */
const NOT_SALES = /(refund|return|void|cancel|discount|complimentary|comp\b|tip|gratuity|service charge|rounding|change|float|opening|petty|paid ?(in|out)|drawer|مرتجع|مسترد|استرجاع|ملغ|إلغاء|الغاء|خصم|تخفيض|بقشيش|إكرامية|فكة|عهدة|افتتاح)/i;
const TAX = /(vat|tax|ضريبة|الضريبة|ضريبه)/i;
const PAYMENT = /(cash|card|visa|master|amex|mada|network|knet|apple ?pay|نقد|كاش|بطاق|شبكة|فيزا|مدى)/i;
const COUNT = /(orders?|transactions?|checks?|tickets?|receipts?|bills?|invoices?|covers?|guests?|عدد|طلبات|طلب|فواتير|فاتورة|عمليات|إيصالات|ايصالات)/i;

const TOTAL_LABELS = [
  /(total|sales)\s*\(?\s*(incl\.?|including|inc\.?|with)\s*(vat|tax)/i,
  /(إجمالي|اجمالي|مجموع)\s*(المبيعات)?\s*(شامل|متضمن|مع)\s*(ال)?ضريب/i,
  /grand\s*total|total\s*collected|gross\s*total/i,
  /(إجمالي|اجمالي)\s*(المبيعات|الإيرادات|الايرادات)|المجموع\s*الكلي|الإجمالي\s*الكلي/i,
  /total\s*sales|gross\s*sales|sales\s*total|total\s*revenue/i,
];
const NET_LABELS = [
  /(sales|total)\s*\(?\s*(excl\.?|excluding|before|w\/o|without|ex\.?)\s*(vat|tax)/i,
  /(قبل|بدون|غير\s*شامل)\s*(ال)?ضريب/i,
  /net\s*sales|net\s*revenue|taxable\s*(sales|amount)|sub\s*-?total/i,
  /صافي\s*(المبيعات|الإيرادات|الايرادات)|المبيعات\s*الصافية|المجموع\s*الفرعي/i,
];
const VAT_LABELS = [
  /(total\s*)?(vat|tax)\s*(amount|total|collected|\(?5\s*%\)?)?/i,
  /(إجمالي\s*|اجمالي\s*|قيمة\s*)?(ال)?ضريب(ة|ه)(\s*القيمة\s*المضافة)?/i,
];
const ORDERS_LABELS = [
  /(no\.?|number|count|total|#)\s*(of\s*)?(orders|transactions|checks|tickets|receipts|bills|invoices)/i,
  /(orders|transactions|checks|tickets|receipts|bills)\s*(count|no\.?|#)/i,
  /عدد\s*(ال)?(طلبات|فواتير|عمليات|إيصالات|ايصالات|الطلب)/i,
  /^\s*(orders|transactions|checks|tickets|receipts|bills|الطلبات|الفواتير|العمليات)\b/i,
];
const CARD_TOTAL = /(total\s*cards?|cards?\s*total|card\s*payments|إجمالي\s*(ال)?بطاقات|اجمالي\s*(ال)?بطاقات|(ال)?بطاقات|(ال)?شبكة)/i;
const CARD_SCHEME = /(visa|master\s*card|mastercard|amex|american express|mada|knet|apple ?pay|credit\s*card|debit\s*card|\bcard\b|فيزا|ماستر|مدى|بطاقة)/i;
const CASH = /(\bcash\b|نقد(ا|اً|ي|ية)?|كاش)/i;

const AMOUNT = /(\d{1,3}(?:,\d{3})+(?:\.\d{1,3})?|\d+(?:\.\d{1,3})?)/g;

/** The money printed on a line: the last amount, ignoring percentages, counts in brackets and dates. */
function lastAmount(line: string): number | undefined {
  const cleaned = line
    .replace(/\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}/g, ' ')
    .replace(/\d{1,2}:\d{2}(:\d{2})?/g, ' ')
    .replace(/\d+(\.\d+)?\s*%/g, ' ')
    .replace(/\(\s*\d+\s*\)|\b[x×]\s*\d+\b(?![.,]\d)|\b\d+\s*[x×]\b/gi, ' ');
  const amounts = [...cleaned.matchAll(AMOUNT)].map(m => Number(m[1].replace(/,/g, '')));
  const value = amounts.at(-1);
  return value !== undefined && Number.isFinite(value) ? Math.round(value * 100) / 100 : undefined;
}

/** The count printed on a line: the last whole number that is not a money amount with decimals. */
function lastCount(line: string): number | undefined {
  const value = lastAmount(line);
  return value !== undefined && Number.isInteger(value) && value < 1_000_000 ? value : undefined;
}

function first(lines: string[], labels: RegExp[], accept: (line: string) => boolean, read: (line: string) => number | undefined): number | undefined {
  for (const label of labels) {
    for (const line of lines) {
      if (!label.test(line) || !accept(line)) continue;
      const value = read(line);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

/** YYYY-MM-DD from the first date on the report; day before month, as printed in the UAE. */
function readDate(text: string): string | undefined {
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  const local = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/);
  let y: number, m: number, d: number;
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (local) [d, m, y] = [Number(local[1]), Number(local[2]), Number(local[3].length === 2 ? `20${local[3]}` : local[3])];
  else return undefined;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined;
  return date.toISOString().slice(0, 10);
}

export function readZReport(raw: string): ZReport {
  const text = normalizeDigits(raw);
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const sales = (line: string) => !NOT_SALES.test(line) && !PAYMENT.test(line) && !COUNT.test(line.replace(/total/gi, ''));

  const report: ZReport = { found: [], warnings: [] };
  report.date = readDate(text);
  report.total = first(lines, TOTAL_LABELS.slice(0, 2), sales, lastAmount)
    ?? first(lines, TOTAL_LABELS.slice(2), l => sales(l) && !TAX.test(l), lastAmount);
  report.net = first(lines, NET_LABELS.slice(0, 2), sales, lastAmount)
    ?? first(lines, NET_LABELS.slice(2), l => sales(l) && !TAX.test(l), lastAmount);
  report.vat = first(
    lines,
    VAT_LABELS,
    l => !NOT_SALES.test(l) && !PAYMENT.test(l) && !/(incl|including|inc\.|with|excl|excluding|before|without|w\/o|شامل|قبل|بدون|متضمن|taxable|number|no\.|trn|رقم)/i.test(l),
    lastAmount,
  );
  report.orders = first(lines, ORDERS_LABELS, l => !NOT_SALES.test(l), lastCount);
  report.cash = first(lines, [CASH], l => !/(change|float|opening|paid ?(in|out)|petty|drawer|in\s*hand|فكة|عهدة|افتتاح)/i.test(l), lastAmount);

  const cardTotal = first(lines, [CARD_TOTAL], l => !CASH.test(l) && !NOT_SALES.test(l), lastAmount);
  if (cardTotal !== undefined) report.card = cardTotal;
  else {
    const schemes = lines.filter(l => CARD_SCHEME.test(l) && !CASH.test(l) && !NOT_SALES.test(l)).map(lastAmount).filter((v): v is number => v !== undefined);
    if (schemes.length) report.card = Math.round(schemes.reduce((a, b) => a + b, 0) * 100) / 100;
  }

  // A total equal to the net with VAT left out is read as the net; the total then follows from it.
  if (report.total !== undefined && report.net !== undefined && report.vat !== undefined) {
    if (Math.abs(report.net + report.vat - report.total) > 0.05) {
      report.warnings.push([
        `الأرقام المقروءة لا تتطابق: ${report.net} قبل الضريبة + ${report.vat} ضريبة لا يساوي ${report.total}. راجعها مع التقرير.`,
        `The figures read do not add up: ${report.net} before VAT + ${report.vat} VAT is not ${report.total}. Check them against the report.`,
      ]);
    }
  } else if (report.total === undefined && report.net !== undefined && report.vat !== undefined) {
    report.total = Math.round((report.net + report.vat) * 100) / 100;
  } else if (report.total === undefined && report.net !== undefined) {
    // Only the amount before VAT is printed: the total adds 5%, and the person is told so.
    report.total = Math.round(report.net * 105) / 100;
    report.warnings.push([
      `لم يُطبع في التقرير إجمالي شامل الضريبة، فأُضيفت 5% إلى ${report.net}. تأكد منه.`,
      `The report prints no total with VAT, so 5% was added to ${report.net}. Check it.`,
    ]);
  }
  if (report.total !== undefined && report.cash !== undefined && report.card !== undefined && report.cash + report.card > report.total + 1) {
    report.warnings.push([
      'مجموع النقد والبطاقات أكبر من إجمالي المبيعات المقروء. راجع الأرقام قبل الحفظ.',
      'Cash and card together exceed the sales total read. Check the figures before saving.',
    ]);
  }

  report.found = (['total', 'net', 'vat', 'orders', 'cash', 'card'] as const).filter(f => report[f] !== undefined);
  return report;
}
