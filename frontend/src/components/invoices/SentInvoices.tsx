'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Inbox, Loader2, PencilLine, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroCard, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { formatAed } from '@/lib/invoices/invoiceMath';
import { useLocale, useT } from '@/lib/useT';
import type { SentInvoice, SentInvoiceStatus } from '@/types/automation';
import { cn } from '@/lib/utils';

type Props = {
  /** Changes after each send, so the list reloads. */
  version: number;
  /** The reference being edited in the form above, if any. */
  editing: string | null;
  /** Loads a withdrawn invoice into the form above. */
  onEdit: (invoice: SentInvoice) => void;
  /** Called after an invoice is deleted. */
  onDeleted: (reference: string) => void;
  /** How many invoices the account has sent, for the button beside «ترحيل». */
  onCount?: (count: number) => void;
};

const STATUS: Record<SentInvoiceStatus, { ar: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  posted: { ar: 'مرحّلة', en: 'Posted', tone: 'success' },
  pending_approval: { ar: 'بانتظار الاعتماد', en: 'Awaiting approval', tone: 'warning' },
  rejected: { ar: 'مرفوضة', en: 'Rejected', tone: 'danger' },
  withdrawn: { ar: 'مسحوبة للتعديل', en: 'Withdrawn to edit', tone: 'neutral' },
};

const amount = (value: string) => formatAed(Number(value) || 0);

/**
 * «الفواتير المرسلة»: the invoices this account sent, under the audit form. Each one can be
 * withdrawn and edited in the form, sent again under the same reference, or deleted.
 */
export function SentInvoices({ version, editing, onEdit, onDeleted, onCount }: Props) {
  const t = useT();
  const locale = useLocale();
  const english = locale === 'en';
  const [invoices, setInvoices] = useState<SentInvoice[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // useT() and the parent's callback change on every render; keeping them in a ref stops load() from re-running in a loop.
  const latest = useRef({ t, onCount });
  latest.current = { t, onCount };

  const load = useCallback(async () => {
    setError('');
    try {
      const response = await fetch('/api/invoices/mine', { cache: 'no-store' });
      const body = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(body?.invoices)) throw new Error(typeof body?.error === 'string' ? body.error : '');
      setInvoices(body.invoices);
      latest.current.onCount?.(body.invoices.length);
    } catch (failure) {
      setInvoices(current => current ?? []);
      setError((failure instanceof Error && failure.message) || latest.current.t('تعذر تحميل الفواتير المرسلة.', 'Could not load your sent invoices.'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function withdraw(invoice: SentInvoice) {
    if (invoice.status === 'withdrawn') return onEdit(invoice);
    setBusy(invoice.reference);
    try {
      const response = await fetch(`/api/invoices/${invoice.reference}/withdraw`, { method: 'POST' });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.reference) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذر سحب الفاتورة.', 'Could not withdraw the invoice.'));
      onEdit(body as SentInvoice);
      toast.success(t(`سُحبت الفاتورة ${invoice.reference}. عدّلها في النموذج ثم أعد إرسالها.`, `Invoice ${invoice.reference} withdrawn. Edit it in the form, then send it again.`));
      await load();
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : t('تعذر سحب الفاتورة.', 'Could not withdraw the invoice.'));
    } finally {
      setBusy(null);
    }
  }

  async function pushToZoho(reference: string) {
    setBusy(reference);
    try {
      const response = await fetch(`/api/invoices/${reference}/zoho`, { method: 'POST' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذر الإرسال إلى Zoho Books.', 'Could not send to Zoho Books.'));
      if (body?.zoho_status === 'pushed') toast.success(t(`وصلت الفاتورة ${reference} إلى Zoho Books.`, `Invoice ${reference} reached Zoho Books.`));
      else toast.error(body?.zoho_error || t('تعذر الإرسال إلى Zoho Books.', 'Could not send to Zoho Books.'));
      await load();
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : t('تعذر الإرسال إلى Zoho Books.', 'Could not send to Zoho Books.'));
    } finally {
      setBusy(null);
    }
  }

  /** Where the invoice stands in Zoho Books, for linked accounts only. */
  const zoho = (invoice: SentInvoice) => {
    if (invoice.zoho_status === 'pushed') {
      return <span className="block text-xs text-emerald-300">{t('في Zoho Books', 'In Zoho Books')}</span>;
    }
    if (invoice.zoho_status !== 'failed') return null;
    return (
      <span className="flex flex-col items-start gap-1 text-xs text-red-300">
        <span className="max-w-[16rem] whitespace-normal leading-5">{invoice.zoho_error || t('لم تصل إلى Zoho Books.', 'Did not reach Zoho Books.')}</span>
        {invoice.status === 'posted' && (
          <button type="button" onClick={() => void pushToZoho(invoice.reference)} disabled={busy === invoice.reference} className="text-accent underline underline-offset-4 hover:no-underline disabled:opacity-50">
            {t('أعد الإرسال إلى Zoho', 'Send to Zoho again')}
          </button>
        )}
      </span>
    );
  };

  async function remove(reference: string) {
    setBusy(reference);
    try {
      const response = await fetch(`/api/invoices/${reference}`, { method: 'DELETE' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذر حذف الفاتورة.', 'Could not delete the invoice.'));
      setConfirming(null);
      onDeleted(reference);
      toast.success(t(`حُذفت الفاتورة ${reference}.`, `Invoice ${reference} deleted.`));
      await load();
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : t('تعذر حذف الفاتورة.', 'Could not delete the invoice.'));
    } finally {
      setBusy(null);
    }
  }

  const summary = (invoice: SentInvoice) => {
    const count = invoice.lines.length;
    const names = invoice.lines.slice(0, 2).map(line => line.description).join(english ? ', ' : '، ');
    const more = count > 2 ? (english ? ', …' : '، …') : '';
    return english
      ? `${count} ${count === 1 ? 'line' : 'lines'}: ${names}${more}`
      : `${count === 1 ? 'بند واحد' : count === 2 ? 'بندان' : `${count} بنود`}: ${names}${more}`;
  };

  const actions = (invoice: SentInvoice) => {
    const current = editing === invoice.reference;
    const working = busy === invoice.reference;
    return (
      <div className="flex justify-end gap-1.5">
        {confirming === invoice.reference ? (
          <>
            <NeuroButton onClick={() => void remove(invoice.reference)} disabled={working} className="h-9 whitespace-nowrap px-3 text-xs text-red-300">
              {working ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
              {t('تأكيد الحذف', 'Confirm delete')}
            </NeuroButton>
            <NeuroButton onClick={() => setConfirming(null)} disabled={working} className="h-9 whitespace-nowrap px-3 text-xs">
              {t('إلغاء', 'Cancel')}
            </NeuroButton>
          </>
        ) : (
          <>
            <NeuroButton onClick={() => void withdraw(invoice)} disabled={working || current} className="h-9 whitespace-nowrap px-3 text-xs">
              {working ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : invoice.status === 'withdrawn' ? (
                <PencilLine className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Undo2 className="h-3.5 w-3.5" aria-hidden />
              )}
              {invoice.status === 'withdrawn' ? t('عدّل وأعد الإرسال', 'Edit and resend') : t('اسحب وعدّل', 'Withdraw and edit')}
            </NeuroButton>
            <NeuroButton onClick={() => setConfirming(invoice.reference)} disabled={working} className="h-9 w-9 px-0" title={t('حذف', 'Delete')}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">{t(`حذف ${invoice.reference}`, `Delete ${invoice.reference}`)}</span>
            </NeuroButton>
          </>
        )}
      </div>
    );
  };

  return (
    <NeuroCard id="sent-invoices" className="flex min-w-0 scroll-mt-24 flex-col gap-4 lg:col-span-2" aria-labelledby="sent-invoices-title">
      <div className="flex flex-wrap items-center gap-2">
        <Inbox className="h-4 w-4 shrink-0" aria-hidden />
        <h2 id="sent-invoices-title" className="me-auto text-base font-bold">
          {t('الفواتير المرسلة', 'Sent invoices')}
          {invoices && invoices.length > 0 && <span className="ms-2 text-sm font-normal text-mist tabular-nums">({invoices.length})</span>}
        </h2>
        <NeuroButton onClick={() => void load()} className="h-9 px-3 text-xs">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          {t('تحديث', 'Refresh')}
        </NeuroButton>
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {invoices === null ? (
        <p className="flex items-center gap-2 text-sm text-mist">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t('تحميل الفواتير المرسلة', 'Loading your sent invoices')}
        </p>
      ) : invoices.length === 0 ? (
        !error && <p className="text-sm leading-7 text-mist">{t('لم ترسل فواتير بعد. كل فاتورة ترحّلها تظهر هنا، ويمكنك سحبها لتعديلها أو حذفها.', 'No invoices sent yet. Each invoice you post appears here, and you can withdraw it to edit it, or delete it.')}</p>
      ) : (
        <>
        <ul className="flex flex-col gap-2 sm:hidden">
          {invoices.map(invoice => {
            const status = STATUS[invoice.status] ?? STATUS.posted;
            return (
              <li key={invoice.reference} className={cn('flex flex-col gap-2 rounded-xl bg-tint/[0.03] p-3 text-sm', editing === invoice.reference && 'bg-accent/[0.08]')}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{invoice.supplier_name}</span>
                    <span className="block text-xs text-mist" dir="ltr">{invoice.invoice_number}<span className="ms-2 font-mono">{invoice.reference}</span></span>
                  </div>
                  <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums" dir="ltr">{amount(invoice.grand_total)}</span>
                </div>
                <span className="line-clamp-2 leading-6 text-mist">{summary(invoice)}</span>
                {invoice.status === 'rejected' && invoice.decision_note && (
                  <span className="text-xs text-red-300">{t(`سبب الرفض: ${invoice.decision_note}`, `Reason: ${invoice.decision_note}`)}</span>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <NeuroPill tone={status.tone} className="me-auto">{english ? status.en : status.ar}</NeuroPill>
                  {actions(invoice)}
                </div>
                {zoho(invoice)}
              </li>
            );
          })}
        </ul>
        <div className="scrollbar-thin relative -mx-2 hidden overflow-x-auto px-2 sm:block">
          <table className="w-full min-w-[52rem] border-separate border-spacing-y-1.5 text-sm">
            <thead>
              <tr className="text-xs text-mist">
                <th className="px-2 text-start font-semibold">{t('المرجع', 'Reference')}</th>
                <th className="px-2 text-start font-semibold">{t('المورد ورقم الفاتورة', 'Supplier and invoice no.')}</th>
                <th className="px-2 text-start font-semibold">{t('الملخص', 'Summary')}</th>
                <th className="px-2 text-end font-semibold">{t('الإجمالي (درهم)', 'Total (AED)')}</th>
                <th className="px-2 text-start font-semibold">{t('الحالة', 'Status')}</th>
                <th className="px-2 text-end font-semibold"><span className="sr-only">{t('إجراءات', 'Actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {invoices.map(invoice => {
                const status = STATUS[invoice.status] ?? STATUS.posted;
                const current = editing === invoice.reference;
                return (
                  <tr key={invoice.reference} className={cn('align-top [&>td]:bg-tint/[0.03] [&>td]:py-2.5 first:[&>td]:rounded-s-xl last:[&>td]:rounded-e-xl', current && '[&>td]:bg-accent/[0.08]')}>
                    <td className="px-2">
                      <span className="block font-mono text-xs" dir="ltr">{invoice.reference}</span>
                      {invoice.sent_at && (
                        <span className="mt-1 block text-xs text-mist tabular-nums">
                          {new Date(invoice.sent_at).toLocaleDateString(english ? 'en-GB' : 'ar-AE', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                      )}
                    </td>
                    <td className="max-w-[14rem] px-2">
                      <span className="block truncate font-semibold" title={invoice.supplier_name}>{invoice.supplier_name}</span>
                      <span className="block truncate text-xs text-mist" dir="ltr">{invoice.invoice_number}</span>
                    </td>
                    <td className="max-w-[18rem] px-2">
                      <span className="line-clamp-2 leading-6">{summary(invoice)}</span>
                      <span className="mt-0.5 block text-xs text-mist tabular-nums">
                        {t(`قبل الضريبة ${amount(invoice.subtotal)}، الضريبة ${amount(invoice.vat_total)}`, `Before VAT ${amount(invoice.subtotal)}, VAT ${amount(invoice.vat_total)}`)}
                      </span>
                      {invoice.status === 'rejected' && invoice.decision_note && (
                        <span className="mt-1 block text-xs text-red-300">{t(`سبب الرفض: ${invoice.decision_note}`, `Reason: ${invoice.decision_note}`)}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 text-end font-semibold tabular-nums" dir="ltr">{amount(invoice.grand_total)}</td>
                    <td className="whitespace-nowrap px-2">
                      <NeuroPill tone={status.tone}>{english ? status.en : status.ar}</NeuroPill>
                      {current && <span className="mt-1 block text-xs text-accent">{t('في النموذج الآن', 'In the form now')}</span>}
                      <span className="mt-1 block">{zoho(invoice)}</span>
                    </td>
                    <td className="px-2">{actions(invoice)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
      <p className="text-xs leading-6 text-mist">
        {t(
          'السحب يُخرج الفاتورة من الدفتر ومن طابور الاعتماد حتى تعيد إرسالها بالمرجع نفسه. الحذف يزيلها من القائمة، وتبقى محسوبة في حد فواتير هذا الشهر.',
          'Withdrawing takes the invoice out of the books and the approval queue until you send it again under the same reference. Deleting removes it from this list; it still counts towards this month’s invoice limit.',
        )}
      </p>
    </NeuroCard>
  );
}
