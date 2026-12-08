'use client';

import { useEffect, useState } from 'react';
import { LogOut, Trash2 } from 'lucide-react';
import { NeuroButton, NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';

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
    window.location.assign(`/${locale}`);
  }

  return (
    <>
      <NeuroCard className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">المحادثات على هذا الجهاز</h2>
        <p className="text-sm leading-7 text-mist">
          نص محادثاتك محفوظ في هذا المتصفح فقط.{' '}
          {count === null ? '' : count === 0 ? 'لا توجد محادثات محفوظة.' : `المحفوظ الآن: ${count}.`}
        </p>
        <div role="status" className="text-sm text-accent">{cleared ? 'حُذفت المحادثات من هذا الجهاز.' : ''}</div>
        {confirming ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-ink">تُحذف المحادثات نهائياً ولا يمكن استرجاعها.</span>
            <NeuroButton onClick={clearChats}>احذف المحادثات</NeuroButton>
            <NeuroButton onClick={() => setConfirming(false)}>إلغاء</NeuroButton>
          </div>
        ) : (
          <NeuroButton onClick={() => { setCleared(false); setConfirming(true); }} disabled={!count} className="self-start">
            <Trash2 className="h-4 w-4" aria-hidden />
            احذف المحادثات
          </NeuroButton>
        )}
      </NeuroCard>

      <NeuroCard className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">الجلسة</h2>
        <p className="text-sm leading-7 text-mist">تنتهي جلستك تلقائياً بعد ثماني ساعات.</p>
        <NeuroButton onClick={signOut} className="self-start">
          <LogOut className="h-4 w-4" aria-hidden />
          تسجيل الخروج
        </NeuroButton>
      </NeuroCard>
    </>
  );
}
