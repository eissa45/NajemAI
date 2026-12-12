'use client';

import { useEffect, useState } from 'react';
import { Loader2, Trash2, UserPlus } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useLocale } from '@/lib/useT';
import { cn } from '@/lib/utils';
import type { Team } from '@/types/account';

const COUNTS = { ar: new Intl.NumberFormat('ar-AE-u-nu-latn'), en: new Intl.NumberFormat('en-AE') };

type Busy = number | `payroll-${number}` | 'add' | 'leave' | 'accept';

/**
 * The users the account's plan covers. The plan's holder adds the others by email; each works
 * under the plan once signed in with that email. An account added to someone else's plan sees
 * whose plan it is and can leave.
 *
 * Payroll is the holder's alone. The holder may give a user the payroll task here; only then
 * does that user see the payroll page and its figures, and Najem Bot's payroll summary.
 */
export function TeamMembers() {
  const en = useLocale() === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const COUNT = en ? COUNTS.en : COUNTS.ar;
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<Busy | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    call<Team>('/api/account/team').then(setTeam).catch(failure => setNote({ ok: false, text: messageOf(failure) }));
  }, []);

  async function run(key: Busy, request: () => Promise<Team>, done: string) {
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
        <h2 className="min-w-0 flex-1 text-lg font-semibold">{t('المستخدمون', 'Users')}</h2>
        {seats && seats.limit > 1 && (
          <span className={cn('shrink-0 whitespace-nowrap text-sm tabular-nums', seats.used >= seats.limit ? 'text-red-300' : 'text-mist')}>
            {t(`${COUNT.format(seats.used)} من ${COUNT.format(seats.limit)}`, `${COUNT.format(seats.used)} of ${COUNT.format(seats.limit)}`)}
          </span>
        )}
      </div>

      {team?.member_of && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-night/40 p-3 text-sm shadow-well">
          <span className="min-w-0 flex-1 text-ink">
            {!team.member_of.accepted
              ? t(
                  `دعاك ${team.member_of.name} للعمل ضمن باقته. إن قبلت، تُحسب استخداماتك على باقته، وتصبح الملفات التي ترفعها ملفات الفريق ويستطيع ${team.member_of.name} قراءتها.`,
                  `${team.member_of.name} invited you to work under their plan. If you accept, your usage counts against their plan, and the files you upload become the team’s files, which ${team.member_of.name} can read.`,
                )
              : team.member_of.covered
                ? t(`حسابك يعمل ضمن باقة ${team.member_of.name}.`, `Your account works under ${team.member_of.name}’s plan.`)
                : t(
                    `أضافك ${team.member_of.name} إلى فريقه، لكن باقته لا تغطي حسابك الآن.`,
                    `${team.member_of.name} added you to their team, but their plan doesn’t cover your account right now.`,
                  )}
          </span>
          {!team.member_of.accepted && (
            <NeuroButton
              tone="primary"
              onClick={() => run('accept', () => call<Team>('/api/account/team', 'PUT'), t('قبلت الدعوة.', 'You accepted the invitation.'))}
              disabled={busy !== null}
              className="min-h-8 px-3 py-1 text-xs"
            >
              {busy === 'accept' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {t('اقبل الدعوة', 'Accept')}
            </NeuroButton>
          )}
          <NeuroButton
            onClick={() => run(
              'leave',
              () => call<Team>('/api/account/team', 'DELETE'),
              team.member_of?.accepted ? t('غادرت الفريق.', 'You left the team.') : t('رفضت الدعوة.', 'You declined the invitation.'),
            )}
            disabled={busy !== null}
            className="min-h-8 px-3 py-1 text-xs"
          >
            {busy === 'leave' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {team.member_of.accepted ? t('غادر الفريق', 'Leave team') : t('ارفض', 'Decline')}
          </NeuroButton>
        </div>
      )}

      {seats && seats.limit <= 1 && !team?.member_of?.covered && (
        <p className="text-sm leading-7 text-mist">
          {t(
            'باقتك الحالية تشمل مستخدماً واحداً. باقة الأعمال تشمل 5 مستخدمين، وباقة المؤسسات 20، ويعمل الجميع تحت باقة واحدة.',
            'Your current plan includes one user. The Business plan includes 5 users and Enterprise 20, all working under one plan.',
          )}
        </p>
      )}
      {seats && seats.limit > 1 && (
        <p className="text-sm leading-7 text-mist">
          {t(
            'أضف زملاءك ببريدهم الإلكتروني. يصلهم طلب في صفحة حسابهم، وبعد قبوله يعملون تحت باقتك، وحدود الباقة محسوبة على الفريق كله.',
            'Add colleagues by email. They see an invitation on their account page, and once they accept they work under your plan. Plan limits count across the whole team.',
          )}
        </p>
      )}

      {team && team.members.length > 0 && (
        <ul className="flex flex-col gap-2">
          {team.members.map(member => (
            <li key={member.id} className="flex items-center gap-3 rounded-2xl p-3 shadow-raised-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink" dir="ltr">{member.email}</p>
                {member.name && <p className="truncate text-xs text-mist">{member.name}</p>}
                <label className="mt-1.5 inline-flex cursor-pointer items-center gap-2 text-xs text-mist">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={member.payroll}
                    disabled={busy !== null}
                    onChange={event => {
                      const on = event.target.checked;
                      void run(
                        `payroll-${member.id}`,
                        () => call<Team>(`/api/account/team/${member.id}`, 'PUT', { payroll: on }),
                        on
                          ? t('صار بإمكان هذا المستخدم رؤية الرواتب وإعداد ملف حماية الأجور.', 'This user can now see payroll and prepare the WPS file.')
                          : t('سُحبت مهمة الرواتب من هذا المستخدم.', 'The payroll task was taken back from this user.'),
                      );
                    }}
                    className="h-4 w-4 accent-accent"
                  />
                  {busy === `payroll-${member.id}` && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
                  <span>{t('مهمة الرواتب (يرى الرواتب وملف حماية الأجور)', 'Payroll task (sees payroll and the WPS file)')}</span>
                </label>
              </div>
              {!member.covered ? (
                <NeuroPill tone="warning">{t('خارج عدد الباقة', 'Over plan limit')}</NeuroPill>
              ) : member.accepted ? (
                <NeuroPill tone="success">{t('مفعّل', 'Active')}</NeuroPill>
              ) : member.joined ? (
                <NeuroPill tone="info">{t('بانتظار قبول الدعوة', 'Invitation pending')}</NeuroPill>
              ) : (
                <NeuroPill tone="info">{t('لم يسجّل بعد', 'Not signed up yet')}</NeuroPill>
              )}
              <NeuroButton
                onClick={() => run(member.id, () => call<Team>(`/api/account/team/${member.id}`, 'DELETE'), t('حُذف المستخدم من الباقة.', 'User removed from the plan.'))}
                disabled={busy !== null}
                aria-label={t(`احذف ${member.email}`, `Remove ${member.email}`)}
                className="min-h-8 shrink-0 px-3 py-1 text-xs"
              >
                {busy === member.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
                {t('احذف', 'Remove')}
              </NeuroButton>
            </li>
          ))}
        </ul>
      )}

      {canAdd && (
        <form
          onSubmit={event => {
            event.preventDefault();
            void run('add', () => call<Team>('/api/account/team', 'POST', { email }), t('أُضيفت الدعوة. ينضم المستخدم بعد قبولها من صفحة حسابه.', 'Invitation added. The user joins once they accept it.'));
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
            <span className="font-semibold">{t('بريد المستخدم', 'User email')}</span>
            <NeuroInput type="email" dir="ltr" required maxLength={190} placeholder="name@company.ae" value={email} onChange={event => setEmail(event.target.value)} className="text-start" />
          </label>
          <NeuroButton type="submit" tone="primary" disabled={busy !== null}>
            {busy === 'add' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
            {t('أضف المستخدم', 'Add user')}
          </NeuroButton>
        </form>
      )}

      <div role="status" className={cn('text-sm', note?.ok ? 'text-accent' : 'text-red-300')}>{note?.text ?? ''}</div>
    </NeuroCard>
  );
}
