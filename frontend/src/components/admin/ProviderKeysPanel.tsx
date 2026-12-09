'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { NeuroButton, NeuroCard, NeuroInput } from '@/components/neuromorphic/NeuroPrimitives';
import { Pulse } from '@/components/ui/Pulse';
import { tr } from '@/lib/i18n';
import { useLocale, useT } from '@/lib/useT';
import type { ProviderId, ProviderKeyStatus } from '@/types/providerKeys';

const SOURCE_TEXT: Record<ProviderKeyStatus['source'], { ar: string; en: string }> = {
  admin: { ar: 'مضبوط من لوحة الإدارة', en: 'Set from the admin panel' },
  env: { ar: 'مضبوط من إعدادات الخادم', en: 'Set from server settings' },
  none: { ar: 'غير مضبوط', en: 'Not set' },
};

/**
 * Language-model keys. A key typed here goes to the server, is stored encrypted, and is never
 * shown again: the panel only says where the active key comes from and its last four characters.
 */
export function ProviderKeysPanel() {
  const t = useT();
  const locale = useLocale();
  const [rows, setRows] = useState<ProviderKeyStatus[] | null>(null);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [busy, setBusy] = useState<ProviderId | null>(null);

  useEffect(() => {
    const failed = tr(locale, 'تعذر تحميل المفاتيح.', 'Could not load the keys.');
    fetch('/api/admin/provider-keys')
      .then(async response => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : failed);
        setRows(body.data);
      })
      .catch(failure => setError(failure instanceof Error ? failure.message : failed));
  }, [locale]);

  async function send(provider: ProviderId, method: 'PUT' | 'DELETE') {
    setBusy(provider);
    try {
      const response = await fetch(`/api/admin/provider-keys/${provider}`, {
        method,
        headers: method === 'PUT' ? { 'Content-Type': 'application/json' } : undefined,
        body: method === 'PUT' ? JSON.stringify({ key: drafts[provider] ?? '' }) : undefined,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذر الحفظ.', 'Could not save.'));
      setRows(body.data);
      setDrafts(current => ({ ...current, [provider]: '' }));
      toast.success(method === 'PUT' ? t('حُفظ المفتاح.', 'Key saved.') : t('أُزيل المفتاح.', 'Key removed.'));
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : t('تعذر الحفظ.', 'Could not save.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="keys-title">
      <NeuroCard className="flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-accent shadow-well">
            <KeyRound className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id="keys-title" className="text-xl font-semibold">{t('مفاتيح النماذج اللغوية', 'Language model keys')}</h2>
            <p className="mt-1 text-sm leading-7 text-mist">
              {t(
                'يُحفظ المفتاح مشفّراً على الخادم ولا يظهر مرة أخرى. مفتاح اللوحة يتقدّم على مفتاح إعدادات الخادم.',
                'The key is stored encrypted on the server and never shown again. A key set here takes priority over the server settings key.',
              )}
            </p>
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {!rows && !error && <Loader2 className="h-5 w-5 animate-spin text-mist" aria-label={t('جارٍ التحميل', 'Loading')} />}

        <ul className="flex flex-col gap-3">
          {rows?.map(row => (
            <li key={row.provider} className="flex flex-col gap-3 rounded-[18px] bg-glass p-4 lg:flex-row lg:items-center">
              <div className="flex min-w-0 items-center gap-3 lg:w-72">
                {row.source === 'none'
                  ? <span className="h-2 w-2 shrink-0 rounded-full bg-mist/40" aria-hidden />
                  : <Pulse className="bg-company-real_estate text-company-real_estate" />}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold" dir="ltr">{row.label}</p>
                  <p className="truncate text-xs text-mist">
                    {SOURCE_TEXT[row.source][locale]}
                    {row.last4 && <> · <span dir="ltr">••••{row.last4}</span></>}
                  </p>
                </div>
              </div>
              <form
                className="flex min-w-0 flex-1 items-center gap-2"
                onSubmit={event => {
                  event.preventDefault();
                  if (drafts[row.provider]) void send(row.provider, 'PUT');
                }}
              >
                <label htmlFor={`key-${row.provider}`} className="sr-only">{t(`مفتاح ${row.label}`, `${row.label} key`)}</label>
                <NeuroInput
                  id={`key-${row.provider}`}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  dir="ltr"
                  placeholder={row.source === 'none' ? t('الصق المفتاح', 'Paste the key') : t('الصق مفتاحاً جديداً للاستبدال', 'Paste a new key to replace it')}
                  value={drafts[row.provider] ?? ''}
                  onChange={event => setDrafts(current => ({ ...current, [row.provider]: event.target.value }))}
                  className="min-w-0 flex-1"
                />
                <NeuroButton type="submit" tone="primary" disabled={busy !== null || !drafts[row.provider]}>
                  {busy === row.provider && <Loader2 className="h-4 w-4 animate-spin" />}
                  {t('حفظ', 'Save')}
                </NeuroButton>
                {row.source === 'admin' && (
                  <NeuroButton type="button" disabled={busy !== null} onClick={() => void send(row.provider, 'DELETE')} title={t('إزالة مفتاح اللوحة', 'Remove the key set here')}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                    <span className="sr-only">{t(`إزالة مفتاح ${row.label}`, `Remove ${row.label} key`)}</span>
                  </NeuroButton>
                )}
              </form>
            </li>
          ))}
        </ul>
      </NeuroCard>
    </section>
  );
}
