/**
 * Live invoice arithmetic in integer fils, identical step for step to
 * backend/app/Services/InvoiceCalculator.php. The server
 * recomputes before posting; this only drives the live editor.
 */
import type { Decision, InvoiceLine, InvoiceTotals, InvoiceTotalsWire, PostLedgerResult, PostLedgerResultWire } from '../../types/automation';

export const DEFAULT_THRESHOLD_AED = 50000;
export const VAT_RATE_PERCENT = 5;

// Same bounds as the Laravel validator, which also keep every product below 2^53.
export const MAX_QUANTITY = 10000;
export const MAX_UNIT_PRICE = 1000000;

const aed = (fils: number) => Math.round(fils) / 100;

export function calculateInvoice(lines: InvoiceLine[], thresholdAed = DEFAULT_THRESHOLD_AED, vatRatePercent = VAT_RATE_PERCENT): InvoiceTotals {
  let subtotal = 0;
  let vat = 0;

  const rows = lines.map(line => {
    const quantityMilli = Math.round(clamp(line.quantity, MAX_QUANTITY) * 1000);
    const priceFils = Math.round(clamp(line.unit_price, MAX_UNIT_PRICE) * 100);
    const netFils = Math.floor((quantityMilli * priceFils + 500) / 1000);
    const vatFils = line.taxable ? Math.floor((netFils * vatRatePercent + 50) / 100) : 0;
    subtotal += netFils;
    vat += vatFils;
    return {
      ...line,
      quantity: quantityMilli / 1000,
      unit_price: aed(priceFils),
      net: aed(netFils),
      vat: aed(vatFils),
      total: aed(netFils + vatFils),
    };
  });

  const grand = subtotal + vat;
  // A threshold of 0 means no ceiling: nothing is escalated.
  const decision: Decision = thresholdAed === 0 || grand <= thresholdAed * 100 ? 'AUTO_PASS' : 'ESCALATE_WHATSAPP';

  return {
    currency: 'AED',
    vat_rate_percent: vatRatePercent,
    lines: rows,
    subtotal: aed(subtotal),
    vat_total: aed(vat),
    grand_total: aed(grand),
    subtotal_fils: subtotal,
    vat_total_fils: vat,
    grand_total_fils: grand,
    threshold_aed: thresholdAed,
    decision,
  };
}

const num = (value: string | number): number => (typeof value === 'number' ? value : Number(value));

/** Laravel sends amounts as exact decimal strings; the app works in numbers. */
export function totalsFromWire(wire: InvoiceTotalsWire): InvoiceTotals {
  return {
    ...wire,
    lines: wire.lines.map(line => ({
      ...line,
      quantity: num(line.quantity),
      unit_price: num(line.unit_price),
      net: num(line.net),
      vat: num(line.vat),
      total: num(line.total),
    })),
    subtotal: num(wire.subtotal),
    vat_total: num(wire.vat_total),
    grand_total: num(wire.grand_total),
  };
}

export function postResultFromWire(wire: PostLedgerResultWire): PostLedgerResult {
  return {
    ...wire,
    totals: totalsFromWire(wire.totals),
    ledger_entries: wire.ledger_entries.map(entry => ({ ...entry, debit: num(entry.debit), credit: num(entry.credit) })),
  };
}

function clamp(value: number, max: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), max) : 0;
}

export function formatAed(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** UAE Tax Registration Number: 15 digits. */
export function isValidTrn(trn: string): boolean {
  return /^\d{15}$/.test(trn);
}
