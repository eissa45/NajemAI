'use client';

import { useState } from 'react';
import { Loader2, UserX } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

// Same key the chat screen saves under (components/chat/NajemChat.tsx).
const CHATS_KEY = 'najem-chats-v1';

/** Deletes the account for good: its row, contact channels, plan and saved workflows, and this browser's chats. */
export function DeleteAccount({ email, locale, admin }: { email: string; locale: string; admin: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    if (!matches) return;
    setBusy(true);
    setError('');
    try {
      await call('/api/account', 'DELETE', { confirm_email: typed.trim() });
      localStorage.removeItem(CHATS_KEY);
      window.location.assign(`/${locale}`);
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  return (
    <NeuroCard className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t('حذف الحساب والبيانات', 'Delete account and data')}</h2>
      <p className="text-sm leading-7 text-mist">
        {t(
          'يُحذف حسابك نهائياً مع بيانات التواصل والباقة وسير العمل المحفوظ، وتُمسح محادثاتك من هذا المتصفح. لا يمكن التراجع بعد الحذف.',
          'Your account is deleted for good, with its contact details, plan and saved workflows, and your chats are cleared from this browser. This cannot be undone.',
        )}
      </p>
      {admin ? (
        <p className="text-sm leading-7 text-ink">{t('حساب المسؤول لا يُحذف من هنا، حتى لا تبقى لوحة الإدارة بلا مسؤول.', 'An administrator account can’t be deleted here, so the admin panel is never left without an administrator.')}</p>
      ) : open ? (
        <form onSubmit={remove} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm">
            <span>{t('للتأكيد اكتب بريد حسابك:', 'To confirm, type your account email:')} <bdi dir="ltr" className="font-semibold text-ink">{email}</bdi></span>
            <NeuroInput dir="ltr" type="email" autoComplete="off" value={typed} onChange={event => setTyped(event.target.value)} className="text-start sm:max-w-sm" />
          </label>
          <div className="flex flex-wrap gap-3">
            <NeuroButton type="submit" disabled={!matches || busy} className="text-red-300">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserX className="h-4 w-4" aria-hidden />}
              {t('احذف حسابي نهائياً', 'Delete my account for good')}
            </NeuroButton>
            <NeuroButton onClick={() => { setOpen(false); setTyped(''); setError(''); }} disabled={busy}>{t('إلغاء', 'Cancel')}</NeuroButton>
          </div>
        </form>
      ) : (
        <NeuroButton onClick={() => setOpen(true)} className="self-start text-red-300">
          <UserX className="h-4 w-4" aria-hidden />
          {t('احذف حسابي', 'Delete my account')}
        </NeuroButton>
      )}
      <div role="alert" className="text-sm text-red-300">{error}</div>
    </NeuroCard>
  );
}
