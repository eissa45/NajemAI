'use client';

import { useEffect, useState } from 'react';
import { BookOpenCheck, Loader2, Unplug } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

type AccountKey = 'expense_account_id' | 'vat_account_id' | 'payable_account_id';
type State = {
  configured: boolean;
  connected: boolean;
  ready: boolean;
  organization: { id: string; name: string; currency: string | null } | null;
  accounts: Record<AccountKey, string | null> | null;
  auto_push: boolean;
  connected_at: string | null;
};
type Options = {
  organizations: { id: string; name: string; currency: string }[];
  accounts: { id: string; name: string; code: string; type: string }[];
};
type Note = { ok: boolean; text: string } | null;

const SELECT = 'min-h-10 w-full rounded-[14px] bg-night/60 px-3 py-2 text-sm text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent';

const ACCOUNT_LABELS: { key: AccountKey; ar: string; en: string; hint: { ar: string; en: string } }[] = [
  { key: 'expense_account_id', ar: 'حساب المشتريات والمصروفات (مدين)', en: 'Purchases and expenses account (debit)', hint: { ar: 'قيمة الفاتورة قبل الضريبة', en: 'The invoice before VAT' } },
  { key: 'vat_account_id', ar: 'حساب ضريبة المدخلات (مدين)', en: 'Input VAT account (debit)', hint: { ar: 'ضريبة القيمة المضافة القابلة للاسترداد', en: 'Recoverable VAT' } },
  { key: 'payable_account_id', ar: 'حساب الذمم الدائنة (دائن)', en: 'Accounts payable (credit)', hint: { ar: 'المستحق للمورد شاملاً الضريبة', en: 'Owed to the supplier, VAT included' } },
];

/**
 * Account → Zoho Books: link the account, choose the organisation and the three accounts, and every
 * posted purchase invoice reaches Zoho as a balanced journal. Najem's own records stay as they are.
 */
export function ZohoBooksConnect({ locale }: { locale: string }) {
  const t = useT();
  const [state, setState] = useState<State | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [draft, setDraft] = useState<Record<AccountKey, string>>({ expense_account_id: '', vat_account_id: '', payable_account_id: '' });
  const [org, setOrg] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  function adopt(next: State) {
    setState(next);
    setOrg(next.organization?.id ?? '');
    setDraft({
      expense_account_id: next.accounts?.expense_account_id ?? '',
      vat_account_id: next.accounts?.vat_account_id ?? '',
      payable_account_id: next.accounts?.payable_account_id ?? '',
    });
  }

  async function loadOptions() {
    try {
      setOptions(await call<Options>('/api/account/connect/zoho/options'));
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    }
  }

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('zoho');
    if (result) {
      setNote(result === 'connected'
        ? { ok: true, text: t('رُبط Zoho Books. تأكد من الحسابات ثم احفظ.', 'Zoho Books is linked. Check the accounts, then save.') }
        : result === 'cancelled'
          ? { ok: false, text: t('أُلغي الربط من صفحة Zoho.', 'The link was cancelled on the Zoho page.') }
          : { ok: false, text: t('تعذّر إكمال الربط مع Zoho Books. حاول مرة أخرى.', 'The Zoho Books link could not be completed. Please try again.') });
    }
    call<State>('/api/account/connect/zoho')
      .then(next => {
        adopt(next);
        if (next.connected) void loadOptions();
      })
      .catch(failure => setNote({ ok: false, text: messageOf(failure) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function connect() {
    setBusy('connect');
    setNote(null);
    try {
      const { url } = await call<{ url: string }>('/api/account/connect/zoho/start', 'POST', { locale });
      window.location.assign(url);
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
      setBusy(null);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy('save');
    setNote(null);
    try {
      const orgChanged = org !== state?.organization?.id;
      const next = await call<State>('/api/account/connect/zoho', 'PUT', orgChanged
        ? { organization_id: org }
        : { organization_id: org, ...Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v || null])), auto_push: state?.auto_push ?? true });
      adopt(next);
      if (orgChanged) await loadOptions();
      setNote({ ok: true, text: next.ready
        ? t('حُفظ. كل فاتورة مرحّلة تصل إلى Zoho Books قيدَ يومية.', 'Saved. Every posted invoice reaches Zoho Books as a journal.')
        : t('اختر الحسابات الثلاثة ثم احفظ.', 'Choose the three accounts, then save.') });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function toggleAuto() {
    if (!state?.organization) return;
    setBusy('auto');
    try {
      adopt(await call<State>('/api/account/connect/zoho', 'PUT', { organization_id: state.organization.id, auto_push: !state.auto_push }));
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    if (!window.confirm(t('فصل Zoho Books؟ لن تُرسل الفواتير القادمة إليه، وما أُرسل سابقاً يبقى فيه.', 'Disconnect Zoho Books? New invoices will not be sent; what was sent stays there.'))) return;
    setBusy('disconnect');
    try {
      adopt(await call<State>('/api/account/connect/zoho', 'DELETE'));
      setOptions(null);
      setNote({ ok: true, text: t('فُصل Zoho Books وسُحبت صلاحية نجم فيه.', 'Zoho Books is disconnected and Najem’s permission withdrawn.') });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  const accountName = (id: string) => {
    const account = options?.accounts.find(a => a.id === id);
    return account ? `${account.code ? account.code + ' · ' : ''}${account.name}` : id;
  };

  return (
    <NeuroCard id="zoho-books" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <BookOpenCheck className="h-5 w-5 text-accent" aria-hidden />
          {t('الربط مع Zoho Books', 'Zoho Books')}
          {state?.ready && <NeuroPill tone="success">{t('مربوط', 'Linked')}</NeuroPill>}
        </h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'كل فاتورة شراء يرحّلها نجم أو تعتمدها الإدارة تصل إلى Zoho Books قيدَ يومية متوازناً: المشتريات وضريبة المدخلات مديناً، والذمم الدائنة دائناً، برقم مرجع نجم. وإذا سحبت فاتورة لتعديلها يُحذف قيدها من Zoho ثم يُرسل المعدّل. يرى نجم دليل الحسابات ويُنشئ القيود ويحذفها فقط.',
            'Every purchase invoice Najem posts, or management approves, reaches Zoho Books as a balanced journal: purchases and input VAT debited, accounts payable credited, under Najem’s reference. Withdraw an invoice to edit it and its journal is removed from Zoho, then the corrected one is sent. Najem only reads the chart of accounts and creates or deletes journals.',
          )}
        </p>
      </div>

      {state && !state.configured && (
        <p className="text-sm leading-7 text-mist">{t('ربط Zoho Books غير مفعّل على الخادم بعد.', 'The Zoho Books link is not switched on on the server yet.')}</p>
      )}

      {state?.configured && !state.connected && (
        <div className="flex flex-wrap items-center gap-2">
          <NeuroButton tone="primary" onClick={connect} disabled={busy !== null}>
            {busy === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <BookOpenCheck className="h-4 w-4" aria-hidden />}
            {t('اربط Zoho Books', 'Link Zoho Books')}
          </NeuroButton>
          <span className="text-xs text-mist">{t('ستنتقل إلى صفحة Zoho لتوافق على الصلاحيات ثم تعود هنا.', 'You go to Zoho to approve, then come back here.')}</span>
        </div>
      )}

      {state?.connected && (
        <form onSubmit={save} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            {t('المنشأة في Zoho Books', 'Organisation in Zoho Books')}
            <select className={SELECT} value={org} onChange={event => setOrg(event.target.value)} disabled={!options}>
              {!org && <option value="">{t('اختر المنشأة', 'Choose the organisation')}</option>}
              {(options?.organizations ?? (state.organization ? [{ ...state.organization, currency: state.organization.currency ?? '' }] : [])).map(o => (
                <option key={o.id} value={o.id}>{o.name}{o.currency ? ` (${o.currency})` : ''}</option>
              ))}
            </select>
          </label>
          {state.organization?.currency && state.organization.currency !== 'AED' && (
            <p role="alert" className="text-sm text-amber-300">{t('عملة هذه المنشأة ليست الدرهم، فلن تُرسل إليها الفواتير.', 'This organisation’s currency is not AED, so invoices will not be sent to it.')}</p>
          )}
          {state.organization && org === state.organization.id && ACCOUNT_LABELS.map(field => (
            <label key={field.key} className="flex flex-col gap-1 text-sm">
              <span>{t(field.ar, field.en)} <span className="text-xs text-mist">— {t(field.hint.ar, field.hint.en)}</span></span>
              <select className={SELECT} value={draft[field.key]} onChange={event => setDraft({ ...draft, [field.key]: event.target.value })} disabled={!options}>
                <option value="">{t('اختر الحساب', 'Choose the account')}</option>
                {draft[field.key] && !options?.accounts.some(a => a.id === draft[field.key]) && <option value={draft[field.key]}>{accountName(draft[field.key])}</option>}
                {options?.accounts.map(a => <option key={a.id} value={a.id}>{accountName(a.id)}</option>)}
              </select>
            </label>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <NeuroButton type="submit" tone="primary" disabled={busy !== null || !org}>
              {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {org !== state.organization?.id ? t('اختر هذه المنشأة', 'Use this organisation') : t('احفظ الحسابات', 'Save accounts')}
            </NeuroButton>
            {state.organization && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={state.auto_push} onChange={toggleAuto} disabled={busy !== null} className="h-4 w-4 accent-[var(--accent,#7c4dff)]" />
                {t('أرسل الفواتير المرحّلة تلقائياً', 'Send posted invoices automatically')}
              </label>
            )}
            <NeuroButton onClick={disconnect} disabled={busy !== null}>
              {busy === 'disconnect' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Unplug className="h-4 w-4" aria-hidden />}
              {t('افصل', 'Disconnect')}
            </NeuroButton>
          </div>
        </form>
      )}

      <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
    </NeuroCard>
  );
}
