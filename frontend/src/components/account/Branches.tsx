'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Archive, Loader2, Pencil, Store } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

type Branch = { id: number; name: string; cashier_ids: number[]; closings: number };
type Member = { id: number; name: string; email: string };
type State = { is_holder: boolean; branches: Branch[]; members: Member[] };
type Note = { ok: boolean; text: string } | null;

/**
 * Account → branches: the plan holder adds, renames and archives branches, and makes team members
 * the cashiers who enter each branch's daily closing. Shown to the plan holder only.
 */
export function Branches({ onChange }: { onChange?: () => void }) {
  const t = useT();
  const [state, setState] = useState<State | null>(null);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    call<State>('/api/account/branches').then(setState).catch(() => setState(null));
  }, []);

  async function run(key: string, action: () => Promise<State>, done: string) {
    setBusy(key);
    setNote(null);
    try {
      setState(await action());
      setNote({ ok: true, text: done });
      onChange?.();
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value) return;
    run('add', () => call<State>('/api/account/branches', 'POST', { name: value }), t(`أُضيف فرع «${value}».`, `Branch “${value}” added.`))
      .then(() => setName(''));
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    const { id, name: value } = renaming;
    run(`rename-${id}`, () => call<State>(`/api/account/branches/${id}`, 'PUT', { name: value.trim() }), t('حُفظ الاسم.', 'Name saved.'))
      .then(() => setRenaming(null));
  }

  function toggleCashier(branch: Branch, member: Member) {
    const ids = branch.cashier_ids.includes(member.id)
      ? branch.cashier_ids.filter(id => id !== member.id)
      : [...branch.cashier_ids, member.id];
    run(`cashier-${branch.id}-${member.id}`, () => call<State>(`/api/account/branches/${branch.id}`, 'PUT', { cashier_ids: ids }),
      ids.includes(member.id)
        ? t(`${member.name} صار كاشير «${branch.name}».`, `${member.name} is now cashier of “${branch.name}”.`)
        : t(`لم يعد ${member.name} كاشير «${branch.name}».`, `${member.name} is no longer cashier of “${branch.name}”.`));
  }

  function archive(branch: Branch) {
    run(`archive-${branch.id}`, () => call<State>(`/api/account/branches/${branch.id}`, 'DELETE'),
      t(`أُزيل فرع «${branch.name}». أيام إقفاله السابقة محفوظة وتبقى في المجاميع.`, `Branch “${branch.name}” removed. Its past closings are kept in the totals.`));
  }

  if (!state?.is_holder) return null;

  return (
    <NeuroCard id="branches" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Store className="h-5 w-5 text-accent" aria-hidden />
          {t('الفروع والكاشير', 'Branches and cashiers')}
        </h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'أضف فروع منشأتك، واختر لكل فرع كاشيراً من مستخدمي فريقك يُدخل إقفاله اليومي. الكاشير يرى فرعه فقط، وأنت ترى كل الفروع. بلا فروع، يبقى إقفال واحد لكل يوم.',
            'Add your branches and pick, for each, the team members who enter its daily closing. A cashier sees only their branch; you see them all. With no branch, there is one closing a day.',
          )}
        </p>
      </div>

      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-sm">
          {t('اسم الفرع', 'Branch name')}
          <NeuroInput value={name} maxLength={80} onChange={event => setName(event.target.value)} placeholder={t('مثال: فرع المرسى', 'e.g. Marina branch')} />
        </label>
        <NeuroButton type="submit" tone="primary" disabled={busy !== null || !name.trim()}>
          {busy === 'add' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {t('أضف الفرع', 'Add branch')}
        </NeuroButton>
      </form>

      {state.branches.length > 0 && (
        <ul className="flex flex-col gap-3">
          {state.branches.map(branch => (
            <li key={branch.id} className="rounded-xl border border-white/10 p-3">
              <div className="flex flex-wrap items-center gap-2">
                {renaming?.id === branch.id ? (
                  <form onSubmit={rename} className="flex flex-1 flex-wrap items-center gap-2">
                    <NeuroInput value={renaming.name} maxLength={80} onChange={event => setRenaming({ id: branch.id, name: event.target.value })} className="min-w-[12rem] flex-1" aria-label={t('الاسم الجديد', 'New name')} />
                    <NeuroButton type="submit" disabled={busy !== null || !renaming.name.trim()}>{t('احفظ', 'Save')}</NeuroButton>
                    <NeuroButton onClick={() => setRenaming(null)} disabled={busy !== null}>{t('إلغاء', 'Cancel')}</NeuroButton>
                  </form>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 truncate font-medium">{branch.name}</span>
                    <span className="shrink-0 text-xs text-mist tabular-nums">{t(`${branch.closings} يوم مُقفل`, `${branch.closings} days closed`)}</span>
                    <button type="button" onClick={() => setRenaming({ id: branch.id, name: branch.name })} disabled={busy !== null}
                      className="rounded p-1 text-mist hover:text-accent disabled:opacity-50" aria-label={t(`أعد تسمية ${branch.name}`, `Rename ${branch.name}`)}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </button>
                    <button type="button" onClick={() => archive(branch)} disabled={busy !== null}
                      className="rounded p-1 text-mist hover:text-red-300 disabled:opacity-50" aria-label={t(`أزل ${branch.name}`, `Remove ${branch.name}`)}>
                      {busy === `archive-${branch.id}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}
                    </button>
                  </>
                )}
              </div>
              <div className="mt-2 text-sm">
                <span className="text-mist">{t('الكاشير:', 'Cashiers:')}</span>
                {state.members.length === 0 ? (
                  <span className="ms-2 text-mist">{t('أضف مستخدمين إلى فريقك أولاً من «المستخدمون».', 'Add users to your team first, under Users.')}</span>
                ) : (
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    {state.members.map(member => (
                      <label key={member.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={branch.cashier_ids.includes(member.id)}
                          disabled={busy !== null}
                          onChange={() => toggleCashier(branch, member)}
                          className="h-4 w-4 accent-[var(--accent,#7c4dff)]"
                        />
                        <span>{member.name}</span>
                        <span className="text-xs text-mist" dir="ltr">{member.email}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
    </NeuroCard>
  );
}
