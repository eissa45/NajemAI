'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { NeuroButton, NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { fmtDate, ws } from '@/lib/workspace/client';
import { cn } from '@/lib/utils';
import { Empty, Note, PageHead, useWsT } from './ui';

type Item = { id: number; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string };

/** What the agents and automations did for you: minutes ready, due tasks, bookings, voice replies. */
export function Inbox() {
  const { t, en } = useWsT();
  const [items, setItems] = useState<Item[]>([]);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    try { setItems((await ws<{ items: Item[] }>('notifications')).items); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
  }, []);
  useEffect(() => { void load(); const timer = setInterval(() => void load(), 30000); return () => clearInterval(timer); }, [load]);

  // Links point at app pages: /docs/{uuid} opens in the documents screen.
  const href = (link: string) => {
    const doc = link.match(/^\/docs\/([0-9a-f-]{36})$/);
    return `/${en ? 'en' : 'ar'}${doc ? `/docs?doc=${doc[1]}` : link.replace(/^\/projects\/tasks\/.*/, '/projects')}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHead title={t('التنبيهات', 'Notifications')} lead={t('ما أنجزه الوكلاء والأتمتة لك، والمهام المستحقة، والمواعيد القريبة.', 'What the agents and automations did for you, tasks coming due, and upcoming meetings.')}
        actions={<NeuroButton onClick={() => void ws('notifications/read', 'POST', {}).then(load)}><CheckCheck className="h-4 w-4" aria-hidden />{t('تعليم الكل كمقروء', 'Mark all read')}</NeuroButton>} />
      <Note note={note} />
      <NeuroCard>
        <ul className="flex flex-col gap-2">
          {items.map((n) => (
            <li key={n.id} className={cn('rounded-[14px] p-3 shadow-well', !n.read_at && 'ring-1 ring-accent/40')}>
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 font-medium">{n.link ? <Link className="hover:text-accent" href={href(n.link)}>{n.title}</Link> : n.title}</p>
                <span className="text-xs text-mist">{fmtDate(n.created_at, en)}</span>
              </div>
              {n.body && <p className="mt-1 text-sm leading-7 text-mist">{n.body}</p>}
            </li>
          ))}
          {items.length === 0 && <li><Empty>{t('لا توجد تنبيهات.', 'No notifications.')}</Empty></li>}
        </ul>
      </NeuroCard>
    </div>
  );
}
