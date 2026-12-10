'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { formatAed } from '@/lib/invoices/invoiceMath';
import { DIRECTION, tr, type Locale } from '@/lib/i18n';
import { useLocale, useT } from '@/lib/useT';
import { cn } from '@/lib/utils';
import {
  INVOICE_STATUSES,
  INVOICE_STATUS_LABEL,
  type AdminInvoice,
  type AdminInvoiceDetail,
  type AdminOverview,
  type AdminPage,
  type InvoiceStatus,
} from '@/types/admin';

const DATE: Record<Locale, Intl.DateTimeFormat> = {
  ar: new Intl.DateTimeFormat('ar-AE-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }),
  en: new Intl.DateTimeFormat('en-AE', { dateStyle: 'medium', timeStyle: 'short' }),
};
const when = (iso: string | null, locale: Locale) => (iso ? DATE[locale].format(new Date(iso)) : '—');
const aed = (value: string | number) => formatAed(Number(value));

const STATUS_TONE: Record<InvoiceStatus, 'success' | 'warning' | 'danger'> = {
  posted: 'success',
  pending_approval: 'warning',
  rejected: 'danger',
};

const ESCALATION: Record<NonNullable<AdminInvoice['escalation_status']>, { ar: string; en: string }> = {
  sent: { ar: 'أُرسل طلب واتساب', en: 'WhatsApp request sent' },
  not_configured: { ar: 'واتساب غير مفعّل: متابعة يدوية', en: 'WhatsApp is off: follow up by hand' },
  failed: { ar: 'تعذر إرسال واتساب', en: 'WhatsApp could not be sent' },
};


type Decision = { invoice: AdminInvoice; action: 'approve' | 'reject' };

/** Thin client for /api/admin: a lost session sends the page back to sign-in. */
function useAdminApi() {
  const router = useRouter();
  const locale = useLocale();
  return useCallback(
    async <T,>(path: string, init?: { method?: 'POST' | 'DELETE'; body?: unknown }): Promise<T> => {
      const response = await fetch(`/api/admin/${path}`, {
        method: init?.method ?? 'GET',
        headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
        cache: 'no-store',
      });
      const body = await response.json().catch(() => null);
      if (response.status === 401) {
        router.refresh();
        throw new Error(body?.error ?? tr(locale, 'انتهت الجلسة.', 'Your session has ended.'));
      }
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : tr(locale, 'تعذر تحميل البيانات.', 'Could not load the data.'));
      return body as T;
    },
    [router, locale],
  );
}

export function AdminDashboard() {
  const api = useAdminApi();
  const router = useRouter();
  const t = useT();
  const locale = useLocale();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [registerVersion, setRegisterVersion] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setOverview(await api<AdminOverview>('overview'));
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : tr(locale, 'تعذر تحميل البيانات.', 'Could not load the data.'));
    } finally {
      setLoading(false);
    }
  }, [api, locale]);

  useEffect(() => {
    load();
  }, [load]);

  async function signOut() {
    await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => null);
    // Chats are kept in this browser, not per account (components/chat/NajemChat.tsx).
    localStorage.removeItem('najem-chats-v1');
    router.refresh();
  }

  const decided = (invoice: AdminInvoice) => {
    toast.success(
      invoice.status === 'posted'
        ? t(`اعتُمدت الفاتورة ${invoice.reference} ورُحّلت.`, `Invoice ${invoice.reference} approved and posted.`)
        : t(`رُفضت الفاتورة ${invoice.reference}.`, `Invoice ${invoice.reference} rejected.`),
    );
    setDecision(null);
    setRegisterVersion(v => v + 1);
    load();
  };

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="me-auto min-w-0">
          <h1 className="text-3xl font-semibold leading-snug">{t('لوحة الإدارة', 'Admin panel')}</h1>
          <p className="mt-1 text-sm text-mist">
            {overview
              ? t(`آخر تحديث ${when(overview.generated_at, locale)}`, `Last updated ${when(overview.generated_at, locale)}`)
              : t('جارٍ التحميل…', 'Loading…')}
          </p>
        </div>
        <NeuroButton onClick={load} disabled={loading} aria-label={t('تحديث', 'Refresh')}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          {t('تحديث', 'Refresh')}
        </NeuroButton>
        <NeuroButton onClick={signOut}>
          <LogOut className="h-4 w-4" />
          {t('تسجيل الخروج', 'Sign out')}
        </NeuroButton>
      </header>

      {error && (
        <NeuroCard inset className="flex items-center gap-3 text-sm text-amber-300" role="alert">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">{error}</span>
          <NeuroButton onClick={load} className="min-h-8 px-3 py-1 text-xs">{t('إعادة المحاولة', 'Try again')}</NeuroButton>
        </NeuroCard>
      )}

      {overview && (
        <>
          <DecisionQueue overview={overview} onDecide={setDecision} onOpen={setDetail} />
          <Kpis overview={overview} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <InvoiceRegister version={registerVersion} onOpen={setDetail} />
            <div className="flex min-w-0 flex-col gap-6">
              <SystemStatus overview={overview} />
              <TopAgents overview={overview} />
            </div>
          </div>
        </>
      )}

      {decision && <DecisionDialog decision={decision} onClose={() => setDecision(null)} onDone={decided} />}
      {detail && <InvoiceDetailDialog reference={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

/** The administrator's main job: invoices above the threshold wait here for a decision. */
function DecisionQueue({
  overview,
  onDecide,
  onOpen,
}: {
  overview: AdminOverview;
  onDecide: (decision: Decision) => void;
  onOpen: (reference: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const pending = overview.invoices.pending;
  const waiting = overview.invoices.by_status.pending_approval;
  const threshold = overview.system.approval_threshold_aed.toLocaleString("en-US");
  return (
    <section aria-labelledby="queue-title">
      <NeuroCard className="flex flex-col gap-5 ring-1 ring-gold/25">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id="queue-title" className="me-auto text-xl font-semibold">{t('بانتظار قرارك', 'Waiting for your decision')}</h2>
          {waiting.count > 0 && (
            <p className="text-sm text-mist">
              <span className="tabular-nums text-gold">{waiting.count}</span>{' '}
              {waiting.count === 1 ? t('فاتورة', 'invoice') : t('فواتير', 'invoices')} {t('بقيمة', 'worth')}{' '}
              <span className="tabular-nums text-ink" dir="ltr">{aed(waiting.total)}</span> {t('درهم', 'AED')}
            </p>
          )}
        </div>
        {pending.length === 0 ? (
          <p className="flex items-center gap-2 py-4 text-sm text-mist">
            <CircleCheck className="h-4 w-4 text-emerald-300" aria-hidden />
            {t(
              `لا توجد فواتير تنتظر الاعتماد. ما يتجاوز ${threshold} درهم يظهر هنا.`,
              `No invoices are waiting for approval. Invoices over AED ${threshold} show here.`,
            )}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {pending.map(invoice => (
              <li key={invoice.reference} className="grid grid-cols-[minmax(0,1fr)] items-center gap-3 rounded-2xl p-4 shadow-raised-sm md:grid-cols-[minmax(0,1fr)_auto_auto]">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpen(invoice.reference)}
                    className="block max-w-full truncate text-start font-semibold hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    dir="auto"
                  >
                    {invoice.supplier_name}
                  </button>
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-mist">
                    <span dir="ltr" className="font-mono">{invoice.reference}</span>
                    <span>{t('فاتورة', 'Invoice')} <span dir="ltr">{invoice.invoice_number}</span></span>
                    <span>{t('وصلت', 'Received')} {when(invoice.created_at, locale)}</span>
                    {invoice.escalation_status && (
                      <span className={invoice.escalation_status === 'failed' ? 'text-red-300' : undefined}>
                        {ESCALATION[invoice.escalation_status][locale]}
                      </span>
                    )}
                  </p>
                </div>
                <p className="whitespace-nowrap text-start md:text-end">
                  <span className="text-xl font-semibold tabular-nums" dir="ltr">{aed(invoice.grand_total)}</span>
                  <span className="ms-1 text-xs text-mist">{t('درهم', 'AED')}</span>
                </p>
                <div className="flex gap-2">
                  <NeuroButton onClick={() => onDecide({ invoice, action: 'reject' })} aria-label={t(`رفض ${invoice.reference}`, `Reject ${invoice.reference}`)}>
                    <X className="h-4 w-4" />
                    {t('رفض', 'Reject')}
                  </NeuroButton>
                  <NeuroButton tone="primary" onClick={() => onDecide({ invoice, action: 'approve' })} aria-label={t(`اعتماد ${invoice.reference}`, `Approve ${invoice.reference}`)}>
                    <Check className="h-4 w-4" />
                    {t('اعتماد', 'Approve')}
                  </NeuroButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </NeuroCard>
    </section>
  );
}

function Kpis({ overview }: { overview: AdminOverview }) {
  const t = useT();
  const { by_status } = overview.invoices;
  const items: { label: string; count: number; amount?: string; note?: string }[] = [
    { label: t('فواتير مرحّلة', 'Posted invoices'), count: by_status.posted.count, amount: by_status.posted.total },
    { label: t('بانتظار الاعتماد', 'Awaiting approval'), count: by_status.pending_approval.count, amount: by_status.pending_approval.total },
    { label: t('فواتير مرفوضة', 'Rejected invoices'), count: by_status.rejected.count, amount: by_status.rejected.total },
    {
      label: t('سير عمل محفوظ', 'Saved workflows'),
      count: overview.workflows.count,
      note: t(
        `${overview.workflows.legal} بسياق قضائي على النموذج المحلي`,
        `${overview.workflows.legal} with legal context on the local model`,
      ),
    },
  ];
  return (
    <section aria-label={t('الأرقام الرئيسية', 'Key figures')} className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map(item => (
        <NeuroCard key={item.label} inset className="flex flex-col gap-1 p-5">
          <p className="text-sm text-mist">{item.label}</p>
          <p className="text-3xl font-semibold tabular-nums">{item.count}</p>
          <p className="truncate text-xs text-mist">
            {item.amount !== undefined ? (
              <>
                <span dir="ltr" className="tabular-nums">{aed(item.amount)}</span> {t('درهم', 'AED')}
              </>
            ) : (
              item.note
            )}
          </p>
        </NeuroCard>
      ))}
    </section>
  );
}

function InvoiceRegister({ version, onOpen }: { version: number; onOpen: (reference: string) => void }) {
  const api = useAdminApi();
  const t = useT();
  const locale = useLocale();
  const [status, setStatus] = useState<InvoiceStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AdminPage<AdminInvoice> | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ page: String(page) });
    if (status !== 'all') params.set('status', status);
    if (search) params.set('q', search);
    setLoading(true);
    api<AdminPage<AdminInvoice>>(`invoices?${params}`)
      .then(data => alive && setResult(data))
      .catch(failure => alive && toast.error(failure.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, status, search, page, version]);

  return (
    <NeuroCard className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="me-auto text-base font-semibold">{t('سجل الفواتير', 'Invoice register')}</h2>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-mist" aria-label={t('جارٍ التحميل', 'Loading')} />}
        {result && (
          <NeuroPill className="tabular-nums">
            {result.total} {t('فاتورة', result.total === 1 ? 'invoice' : 'invoices')}
          </NeuroPill>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('تصفية حسب الحالة', 'Filter by status')}>
          {(['all', ...INVOICE_STATUSES] as const).map(value => (
            <NeuroButton
              key={value}
              active={status === value}
              aria-pressed={status === value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className="min-h-8 px-3 py-1 text-xs"
            >
              {value === 'all' ? t('الكل', 'All') : INVOICE_STATUS_LABEL[value][locale]}
            </NeuroButton>
          ))}
        </div>
        <div className="relative ms-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/70" aria-hidden />
          <NeuroInput
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('مرجع، مورد، رقم ضريبي أو فاتورة', 'Reference, supplier, TRN or invoice')}
            aria-label={t('بحث في الفواتير', 'Search invoices')}
            maxLength={64}
            className="pe-9"
          />
        </div>
      </div>

      <div className="scrollbar-thin relative -mx-2 overflow-x-auto px-2">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-start text-xs text-mist">
              <th scope="col" className="py-2 text-start font-medium">{t('المرجع', 'Reference')}</th>
              <th scope="col" className="py-2 text-start font-medium">{t('المورد', 'Supplier')}</th>
              <th scope="col" className="py-2 text-start font-medium">{t('التاريخ', 'Date')}</th>
              <th scope="col" className="py-2 text-end font-medium">{t('الإجمالي (درهم)', 'Total (AED)')}</th>
              <th scope="col" className="py-2 text-end font-medium">{t('الحالة', 'Status')}</th>
            </tr>
          </thead>
          <tbody>
            {result?.data.map(invoice => (
              <tr key={invoice.reference} className="border-t border-tint/5">
                <td className="py-2.5 pe-3">
                  <button
                    type="button"
                    onClick={() => onOpen(invoice.reference)}
                    className="font-mono text-xs text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    dir="ltr"
                  >
                    {invoice.reference}
                  </button>
                </td>
                <td className="max-w-[14rem] truncate py-2.5 pe-3" dir="auto">{invoice.supplier_name}</td>
                <td className="whitespace-nowrap py-2.5 pe-3 text-mist">{invoice.invoice_date ?? '—'}</td>
                <td className="whitespace-nowrap py-2.5 pe-3 text-end tabular-nums" dir="ltr">{aed(invoice.grand_total)}</td>
                <td className="py-2.5 text-end">
                  <NeuroPill tone={STATUS_TONE[invoice.status]}>{INVOICE_STATUS_LABEL[invoice.status][locale]}</NeuroPill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result && result.data.length === 0 && (
          <p className="py-8 text-center text-sm text-mist">
            {search || status !== 'all'
              ? t('لا توجد فاتورة مطابقة.', 'No matching invoice.')
              : t('لم تُرحَّل أي فاتورة بعد. تبدأ من صفحة تدقيق الفواتير.', 'No invoices posted yet. They start from the invoice audit page.')}
          </p>
        )}
      </div>

      {result && result.last_page > 1 && (
        <Pager page={result.page} last={result.last_page} onPage={setPage} />
      )}
    </NeuroCard>
  );
}

function Pager({ page, last, onPage }: { page: number; last: number; onPage: (page: number) => void }) {
  const t = useT();
  return (
    <nav className="flex items-center justify-center gap-3 text-sm" aria-label={t('الصفحات', 'Pages')}>
      <NeuroButton onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label={t('الصفحة السابقة', 'Previous page')} className="h-9 w-9 px-0">
        <ChevronRight className="h-4 w-4 ltr:rotate-180" />
      </NeuroButton>
      <span className="tabular-nums text-mist">
        {page} {t('من', 'of')} {last}
      </span>
      <NeuroButton onClick={() => onPage(page + 1)} disabled={page >= last} aria-label={t('الصفحة التالية', 'Next page')} className="h-9 w-9 px-0">
        <ChevronLeft className="h-4 w-4 ltr:rotate-180" />
      </NeuroButton>
    </nav>
  );
}

function SystemStatus({ overview }: { overview: AdminOverview }) {
  const t = useT();
  const { system, invoices } = overview;
  const rows: { label: string; ok: boolean; text: string }[] = [
    { label: t('خادم نجم', 'Najem server'), ok: true, text: t('متصل', 'Connected') },
    {
      label: t('النموذج القضائي المحلي', 'Local legal model'),
      ok: system.ollama.model,
      text: system.ollama.model
        ? t(`جاهز (${system.ollama.model_name})`, `Ready (${system.ollama.model_name})`)
        : system.ollama.daemon
          ? t('الخدمة تعمل والنموذج غير محمّل', 'Service is running but the model is not loaded')
          : t('غير متصل', 'Not connected'),
    },
    {
      label: t('تصعيد واتساب', 'WhatsApp escalation'),
      ok: system.whatsapp_configured,
      text: system.whatsapp_configured ? t('مفعّل', 'On') : t('غير مفعّل: تُتابع الطلبات يدوياً', 'Off: requests are followed up by hand'),
    },
    {
      label: t('كتالوج الوكلاء', 'Agent catalog'),
      ok: system.catalog_agents > 0,
      text: t(`${system.catalog_agents} وكيلاً`, `${system.catalog_agents} agents`),
    },
  ];
  const failed = invoices.escalations.failed;
  return (
    <NeuroCard className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{t('حالة النظام', 'System status')}</h2>
      <ul className="flex flex-col gap-2.5 text-sm">
        {rows.map(row => (
          <li key={row.label} className="flex items-start gap-2">
            {row.ok ? (
              <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" aria-label={t('سليم', 'OK')} />
            ) : (
              <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-label={t('يحتاج انتباهاً', 'Needs attention')} />
            )}
            <span className="min-w-0 flex-1">
              <span className="block">{row.label}</span>
              <span className="block text-xs text-mist">{row.text}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t border-tint/10 pt-3 text-xs text-mist">
        {t('حد الاعتماد التلقائي', 'Auto-approval limit')}{' '}
        <span dir="ltr" className="tabular-nums text-ink">{system.approval_threshold_aed.toLocaleString("en-US")}</span> {t('درهم', 'AED')}
        {failed > 0 && (
          <span className="mt-1 block text-red-300">
            {failed} {t('طلب تصعيد لم يُرسل عبر واتساب.', failed === 1 ? 'escalation request was not sent by WhatsApp.' : 'escalation requests were not sent by WhatsApp.')}
          </span>
        )}
      </p>
    </NeuroCard>
  );
}

function TopAgents({ overview }: { overview: AdminOverview }) {
  const t = useT();
  const agents = overview.workflows.top_agents;
  const max = Math.max(1, ...agents.map(a => a.count));
  return (
    <NeuroCard className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{t('الوكلاء الأكثر استخداماً', 'Most used agents')}</h2>
      {agents.length === 0 ? (
        <p className="text-sm text-mist">{t('يظهر الترتيب بعد حفظ أول سير عمل.', 'The ranking appears after the first workflow is saved.')}</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {agents.map(agent => (
            <li key={agent.id} className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate" title={agent.id}>{agent.name_ar}</span>
                <span className="shrink-0 tabular-nums text-mist">{agent.count}</span>
              </div>
              <span className="h-1.5 rounded-full bg-night shadow-well" aria-hidden>
                <span className="block h-full rounded-full bg-accent/80" style={{ width: `${(agent.count / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </NeuroCard>
  );
}

function Modal({ title, onClose, busy, children }: { title: string; onClose: () => void; busy?: boolean; children: React.ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-night/75 p-4 backdrop-blur-sm" onClick={() => !busy && onClose()}>
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        dir={DIRECTION[locale]}
        className="w-full max-w-xl outline-none"
        onClick={event => event.stopPropagation()}
      >
        <NeuroCard className="scrollbar-thin relative flex max-h-[calc(100dvh-2rem)] flex-col gap-5 overflow-y-auto bg-abyss">
          <div className="flex items-center gap-2">
            <h2 className="me-auto text-lg font-semibold">{title}</h2>
            <NeuroButton onClick={onClose} disabled={busy} aria-label={t('إغلاق', 'Close')} className="h-9 w-9 px-0">
              <X className="h-4 w-4" />
            </NeuroButton>
          </div>
          {children}
        </NeuroCard>
      </div>
    </div>
  );
}

function DecisionDialog({ decision, onClose, onDone }: { decision: Decision; onClose: () => void; onDone: (invoice: AdminInvoice) => void }) {
  const api = useAdminApi();
  const t = useT();
  const { invoice, action } = decision;
  const reject = action === 'reject';
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    if (reject && note.trim().length < 3) {
      setError(t('اكتب سبب الرفض.', 'Write the reason for rejecting.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      onDone(await api<AdminInvoice>(`invoices/${invoice.reference}`, { method: 'POST', body: { action, note: note.trim() } }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('تعذر حفظ القرار.', 'Could not save the decision.'));
      setBusy(false);
    }
  }

  return (
    <Modal title={reject ? t('رفض الفاتورة', 'Reject invoice') : t('اعتماد الفاتورة وترحيلها', 'Approve and post invoice')} onClose={onClose} busy={busy}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt className="text-mist">{t('المورد', 'Supplier')}</dt>
        <dd className="truncate" dir="auto">{invoice.supplier_name}</dd>
        <dt className="text-mist">{t('المرجع', 'Reference')}</dt>
        <dd className="font-mono text-xs" dir="ltr">{invoice.reference}</dd>
        <dt className="text-mist">{t('الإجمالي', 'Total')}</dt>
        <dd className="font-semibold tabular-nums">
          <span dir="ltr">{aed(invoice.grand_total)}</span> {t('درهم', 'AED')}
        </dd>
      </dl>
      <p className="text-sm leading-7 text-mist">
        {reject
          ? t(
              'لن تُرحّل الفاتورة، ويُحفظ السبب في سجلها. لا يمكن ترحيل الفاتورة نفسها لاحقاً.',
              'The invoice will not be posted, and the reason is kept in its record. This invoice cannot be posted later.',
            )
          : t(
              'تُرحّل القيود المحفوظة مع الفاتورة إلى دفتر الأستاذ. لا يمكن التراجع عن الاعتماد من هنا.',
              'The entries saved with the invoice are posted to the general ledger. Approval cannot be undone from here.',
            )}
      </p>
      <label className="flex flex-col gap-2 text-sm">
        <span>{reject ? t('سبب الرفض', 'Reason for rejecting') : t('ملاحظة (اختياري)', 'Note (optional)')}</span>
        <NeuroTextarea
          rows={3}
          maxLength={500}
          value={note}
          onChange={event => setNote(event.target.value)}
          aria-invalid={Boolean(error)}
          autoFocus={reject}
        />
        <span className="text-xs text-mist">{t('يُخفى أي رقم هوية أو آيبان في النص عند الحفظ.', 'Any ID or IBAN number in the text is masked when saved.')}</span>
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <NeuroButton onClick={onClose} disabled={busy}>{t('رجوع', 'Back')}</NeuroButton>
        <NeuroButton tone="primary" onClick={confirm} disabled={busy || (reject && note.trim().length < 3)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : reject ? <X className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {reject ? t('تأكيد الرفض', 'Confirm rejection') : t('تأكيد الاعتماد', 'Confirm approval')}
        </NeuroButton>
      </div>
    </Modal>
  );
}

function InvoiceDetailDialog({ reference, onClose }: { reference: string; onClose: () => void }) {
  const api = useAdminApi();
  const t = useT();
  const locale = useLocale();
  const [invoice, setInvoice] = useState<AdminInvoiceDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api<AdminInvoiceDetail>(`invoices/${reference}`)
      .then(data => alive && setInvoice(data))
      .catch(failure => alive && setError(failure.message));
    return () => {
      alive = false;
    };
  }, [api, reference]);

  return (
    <Modal title={t(`الفاتورة ${reference}`, `Invoice ${reference}`)} onClose={onClose}>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {!invoice && !error && <Loader2 className="mx-auto h-5 w-5 animate-spin text-mist" aria-label={t('جارٍ التحميل', 'Loading')} />}
      {invoice && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <NeuroPill tone={STATUS_TONE[invoice.status]}>{INVOICE_STATUS_LABEL[invoice.status][locale]}</NeuroPill>
            {invoice.escalation_status && <span className="text-xs text-mist">{ESCALATION[invoice.escalation_status][locale]}</span>}
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            {(
              [
                [t('المورد', 'Supplier'), invoice.supplier_name],
                [t('الرقم الضريبي', 'TRN'), invoice.supplier_trn],
                [t('رقم الفاتورة', 'Invoice number'), invoice.invoice_number],
                [t('التاريخ', 'Date'), invoice.invoice_date ?? '—'],
                [t('أمر الشراء', 'Purchase order'), invoice.po_reference ?? '—'],
                [t('وصلت', 'Received'), when(invoice.created_at, locale)],
                ...(invoice.decided_at ? [[t('تاريخ القرار', 'Decided on'), when(invoice.decided_at, locale)]] : []),
                ...(invoice.decision_note ? [[t('ملاحظة القرار', 'Decision note'), invoice.decision_note]] : []),
                ...(invoice.notes ? [[t('ملاحظات', 'Notes'), invoice.notes]] : []),
              ] as [string, string][]
            ).map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-mist">{label}</dt>
                <dd className="min-w-0 break-words" dir="auto">{value}</dd>
              </div>
            ))}
          </dl>

          <section className="flex flex-col gap-2" aria-label={t('البنود', 'Line items')}>
            <h3 className="text-sm font-semibold">{t('البنود', 'Line items')}</h3>
            <ul className="flex flex-col gap-1.5 text-sm">
              {invoice.lines.map(line => (
                <li key={line.position} className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate" dir="auto">{line.description}</span>
                  <span className="shrink-0 text-xs text-mist tabular-nums" dir="ltr">
                    {Number(line.quantity)} × {aed(line.unit_price)}
                  </span>
                  <span className="w-28 shrink-0 text-end tabular-nums" dir="ltr">{aed(line.total)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-2" aria-label={t('القيود', 'Entries')}>
            <h3 className="text-sm font-semibold">{t('القيود المحاسبية', 'Journal entries')}</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-mist">
                  <th scope="col" className="py-1 text-start font-medium">{t('الحساب', 'Account')}</th>
                  <th scope="col" className="py-1 text-end font-medium">{t('مدين', 'Debit')}</th>
                  <th scope="col" className="py-1 text-end font-medium">{t('دائن', 'Credit')}</th>
                </tr>
              </thead>
              <tbody>
                {invoice.ledger_entries.map(entry => (
                  <tr key={entry.code} className="border-t border-tint/5">
                    <td className="py-1.5 pe-2">
                      <span className="font-mono text-mist" dir="ltr">{entry.code}</span> {entry.name_ar}
                    </td>
                    <td className="py-1.5 text-end tabular-nums" dir="ltr">{aed(entry.debit)}</td>
                    <td className="py-1.5 text-end tabular-nums" dir="ltr">{aed(entry.credit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {invoice.status !== 'posted' && (
              <p className="text-xs text-mist">
                {invoice.status === 'rejected'
                  ? t('لم تُرحّل هذه القيود لأن الفاتورة رُفضت.', 'These entries were not posted because the invoice was rejected.')
                  : t('تُرحّل هذه القيود عند الاعتماد.', 'These entries are posted on approval.')}
              </p>
            )}
          </section>
        </>
      )}
    </Modal>
  );
}
