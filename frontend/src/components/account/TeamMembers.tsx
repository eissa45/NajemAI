'use client';

import { useEffect, useState } from 'react';
import { Loader2, Trash2, UserPlus } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { cn } from '@/lib/utils';
import type { Team } from '@/types/account';

const COUNT = new Intl.NumberFormat('ar-AE-u-nu-latn');

/**
 * The users the account's plan covers. The plan's holder adds the others by email; each works
 * under the plan once signed in with that email. An account added to someone else's plan sees
 * whose plan it is and can leave.
 */
export function TeamMembers() {
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<number | 'add' | 'leave' | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    call<Team>('/api/account/team').then(setTeam).catch(failure => setNote({ ok: false, text: messageOf(failure) }));
  }, []);

  async function run(key: number | 'add' | 'leave', request: () => Promise<Team>, done: string) {
    setBusy(key);
    setNote(null);
    try {
      setTeam(await request());
      setNote({ ok: true, text: done });
      if (key === 'add') setEmail('');
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  const seats = team?.seats;
  const canAdd = seats !== undefined && seats.limit > 1 && seats.used < seats.limit && !team?.member_of?.covered;

  return (
    <NeuroCard id="team" className="flex scroll-mt-24 flex-col gap-4">
      <div className="flex items-baseline gap-3">
        <h2 className="min-w-0 flex-1 text-lg font-semibold">المستخدمون</h2>
        {seats && seats.limit > 1 && (
          <span className={cn('shrink-0 whitespace-nowrap text-sm tabular-nums', seats.used >= seats.limit ? 'text-red-300' : 'text-mist')}>
            {COUNT.format(seats.used)} من {COUNT.format(seats.limit)}
          </span>
        )}
      </div>

      {team?.member_of && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-night/40 p-3 text-sm shadow-well">
          <span className="min-w-0 flex-1 text-ink">
            {team.member_of.covered
              ? `حسابك يعمل ضمن باقة ${team.member_of.name}.`
              : `أضافك ${team.member_of.name} إلى فريقه، لكن باقته لا تغطي حسابك الآن.`}
          </span>
          <NeuroButton
            onClick={() => run('leave', () => call<Team>('/api/account/team', 'DELETE'), 'غادرت الفريق.')}
            disabled={busy !== null}
            className="min-h-8 px-3 py-1 text-xs"
          >
            {busy === 'leave' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            غادر الفريق
          </NeuroButton>
        </div>
      )}

      {seats && seats.limit <= 1 && !team?.member_of?.covered && (
        <p className="text-sm leading-7 text-mist">
          باقتك الحالية تشمل مستخدماً واحداً. باقة الأعمال تشمل 5 مستخدمين، وباقة المؤسسات 20، ويعمل الجميع تحت باقة واحدة.
        </p>
      )}
      {seats && seats.limit > 1 && (
        <p className="text-sm leading-7 text-mist">
          أضف زملاءك ببريدهم الإلكتروني. من يدخل بالبريد نفسه يعمل تحت باقتك، وحدود الباقة محسوبة على الفريق كله.
        </p>
      )}

      {team && team.members.length > 0 && (
        <ul className="flex flex-col gap-2">
          {team.members.map(member => (
            <li key={member.id} className="flex items-center gap-3 rounded-2xl p-3 shadow-raised-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink" dir="ltr">{member.email}</p>
                {member.name && <p className="truncate text-xs text-mist">{member.name}</p>}
              </div>
              {!member.covered ? (
                <NeuroPill tone="warning">خارج عدد الباقة</NeuroPill>
              ) : member.joined ? (
                <NeuroPill tone="success">مفعّل</NeuroPill>
              ) : (
                <NeuroPill tone="info">لم يسجّل بعد</NeuroPill>
              )}
              <NeuroButton
                onClick={() => run(member.id, () => call<Team>(`/api/account/team/${member.id}`, 'DELETE'), 'حُذف المستخدم من الباقة.')}
                disabled={busy !== null}
                aria-label={`احذف ${member.email}`}
                className="min-h-8 shrink-0 px-3 py-1 text-xs"
              >
                {busy === member.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
                احذف
              </NeuroButton>
            </li>
          ))}
        </ul>
      )}

      {canAdd && (
        <form
          onSubmit={event => {
            event.preventDefault();
            void run('add', () => call<Team>('/api/account/team', 'POST', { email }), 'أُضيف المستخدم إلى باقتك.');
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
            <span className="font-semibold">بريد المستخدم</span>
            <NeuroInput type="email" dir="ltr" required maxLength={190} placeholder="name@company.ae" value={email} onChange={event => setEmail(event.target.value)} className="text-start" />
          </label>
          <NeuroButton type="submit" tone="primary" disabled={busy !== null}>
            {busy === 'add' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
            أضف المستخدم
          </NeuroButton>
        </form>
      )}

      <div role="status" className={cn('text-sm', note?.ok ? 'text-accent' : 'text-red-300')}>{note?.text ?? ''}</div>
    </NeuroCard>
  );
}
