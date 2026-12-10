'use client';

import { useEffect, useState } from 'react';
import { LogOut, Trash2 } from 'lucide-react';
import { NeuroButton, NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { useT } from '@/lib/useT';

// Same key the chat screen saves under (components/chat/NajemChat.tsx).
const CHATS_KEY = 'najem-chats-v1';

function savedChats(): number {
  try {
    const list = JSON.parse(localStorage.getItem(CHATS_KEY) ?? '[]');
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

/** What an account can do for itself: clear the chats kept in this browser, and sign out. */
export function AccountActions({ locale }: { locale: string }) {
  const t = useT();
  const [count, setCount] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [cleared, setCleared] = useState(false);

  useEffect(() => setCount(savedChats()), []);

  function clearChats() {
    localStorage.removeItem(CHATS_KEY);
    setCount(0);
    setConfirming(false);
    setCleared(true);
  }

  async function signOut() {
    await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => null);
    localStorage.removeItem(CHATS_KEY);
    window.location.assign(`/${locale}`);
  }

  return (
    <>
      <NeuroCard className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{t('المحادثات على هذا الجهاز', 'Chats on this device')}</h2>
        <p className="text-sm leading-7 text-mist">
          {t('نص محادثاتك محفوظ في هذا المتصفح فقط.', 'Your chats are saved in this browser only.')}{' '}
          {count === null ? '' : count === 0 ? t('لا توجد محادثات محفوظة.', 'No saved chats.') : t(`المحفوظ الآن: ${count}.`, `Saved now: ${count}.`)}
        </p>
        <div role="status" className="text-sm text-accent">{cleared ? t('حُذفت المحادثات من هذا الجهاز.', 'Chats deleted from this device.') : ''}</div>
        {confirming ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-ink">{t('تُحذف المحادثات نهائياً ولا يمكن استرجاعها.', 'Chats are deleted for good and cannot be recovered.')}</span>
            <NeuroButton onClick={clearChats}>{t('احذف المحادثات', 'Delete chats')}</NeuroButton>
            <NeuroButton onClick={() => setConfirming(false)}>{t('إلغاء', 'Cancel')}</NeuroButton>
          </div>
        ) : (
          <NeuroButton onClick={() => { setCleared(false); setConfirming(true); }} disabled={!count} className="self-start">
            <Trash2 className="h-4 w-4" aria-hidden />
            {t('احذف المحادثات', 'Delete chats')}
          </NeuroButton>
        )}
      </NeuroCard>

      <NeuroCard className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{t('الجلسة', 'Session')}</h2>
        <p className="text-sm leading-7 text-mist">{t('تنتهي جلستك تلقائياً بعد ثماني ساعات.', 'Your session ends automatically after eight hours.')}</p>
        <NeuroButton onClick={signOut} className="self-start">
          <LogOut className="h-4 w-4" aria-hidden />
          {t('تسجيل الخروج', 'Sign out')}
        </NeuroButton>
      </NeuroCard>
    </>
  );
}
