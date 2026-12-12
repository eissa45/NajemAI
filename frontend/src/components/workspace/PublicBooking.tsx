'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Loader2 } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { pub } from '@/lib/workspace/client';
import { cn } from '@/lib/utils';
import { Empty, Field, Note, useWsT } from './ui';

type Slot = { start: string; end: string; local: string };
type PublicType = { slug: string; title: string; description: string | null; duration_minutes: number; timezone: string; location_type: string; questions: string[] | null; host: string | null };
type GuestView = { status: string; title: string | null; host: string | null; start: string; timezone: string; location: string | null; guest_name: string; manage_token?: string };

const dayKey = (local: string) => local.slice(0, 10);
const dayLabel = (iso: string, en: boolean) => new Intl.DateTimeFormat(en ? 'en-GB' : 'ar-AE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${iso}T12:00:00`));
const when = (iso: string, tz: string, en: boolean) => new Intl.DateTimeFormat(en ? 'en-GB' : 'ar-AE', { dateStyle: 'full', timeStyle: 'short', timeZone: tz }).format(new Date(iso));

/** The public booking page: free times in the host's time zone, then the guest's details. */
export function PublicBooking({ slug }: { slug: string }) {
  const { t, en } = useWsT();
  const [type, setType] = useState<PublicType | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', email: '', phone: '', notes: '', answers: [] as string[] });
  const [done, setDone] = useState<GuestView | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async (start: string | null) => {
    try {
      const data = await pub<{ type: PublicType; slots: Slot[] }>(`book/${slug}?days=14${start ? `&from=${start}` : ''}`);
      setType(data.type); setSlots(data.slots);
      setDay(data.slots[0] ? dayKey(data.slots[0].local) : null);
    } catch { setMissing(true); }
  }, [slug]);
  useEffect(() => { void load(null); }, [load]);

  const days = Array.from(new Set(slots.map((s) => dayKey(s.local))));

  const book = async () => {
    if (!slot) return;
    setBusy(true); setNote(null);
    try {
      window.scrollTo({ top: 0 });
      setDone(await pub<GuestView>(`book/${slug}`, 'POST', { start: slot.start, name: form.name, email: form.email, phone: form.phone || null, notes: form.notes || null, answers: form.answers.filter(Boolean).length ? form.answers : null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
    } catch (e) {
      setNote({ ok: false, text: messageOf(e) });
      void load(from); setSlot(null);
    }
    setBusy(false);
  };

  if (missing) return <Empty>{t('صفحة الحجز غير موجودة أو متوقفة.', 'This booking page does not exist or is paused.')}</Empty>;
  if (!type) return <p className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-mist" aria-label={t('يُحمّل', 'Loading')} /></p>;

  if (done) {
    const manage = done.manage_token ? `${location.origin}/${en ? 'en' : 'ar'}/book/manage/${done.manage_token}` : null;
    return (
      <NeuroCard className="flex flex-col items-center gap-3 py-8 text-center">
        <CalendarCheck className="h-9 w-9 text-emerald-300" aria-hidden />
        <h1 className="text-xl font-semibold">{t('تم تأكيد موعدك', 'Your booking is confirmed')}</h1>
        <p className="leading-8">{done.title} {done.host ? `${t('مع', 'with')} ${done.host}` : ''}<br />{when(done.start, done.timezone, en)}</p>
        {done.location && <p className="text-sm">{t('المكان:', 'Where:')} <span dir="auto">{done.location}</span></p>}
        {manage && <p className="max-w-md text-sm leading-7 text-mist">{t('احفظ هذا الرابط لإلغاء الموعد أو تغييره:', 'Keep this link to cancel or change the booking:')}<br /><a className="break-all text-accent underline" href={manage}>{manage}</a></p>}
      </NeuroCard>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold">{type.title}</h1>
        <p className="mt-1 text-sm text-mist">{type.host ? `${t('مع', 'With')} ${type.host} · ` : ''}{type.duration_minutes} {t('دقيقة', 'minutes')} · {t('بتوقيت', 'Times in')} {type.timezone}</p>
        {type.description && <p className="mt-2 max-w-2xl text-sm leading-7">{type.description}</p>}
      </header>
      <Note note={note} />
      <div className="grid gap-5 md:grid-cols-[1fr_1fr]">
        <NeuroCard className="flex flex-col gap-3">
          <h2 className="font-semibold">{t('اختر اليوم والوقت', 'Pick a day and time')}</h2>
          {days.length === 0 ? <Empty>{t('لا توجد أوقات متاحة في هذه الفترة.', 'No free times in this period.')}</Empty> : (
            <>
              <div className="flex flex-wrap gap-2">
                {days.map((d) => <NeuroButton key={d} active={d === day} className="min-h-9 px-3" onClick={() => { setDay(d); setSlot(null); }}>{dayLabel(d, en)}</NeuroButton>)}
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {slots.filter((s) => dayKey(s.local) === day).map((s) => (
                  <button key={s.start} type="button" onClick={() => setSlot(s)} dir="ltr"
                    className={cn('rounded-[12px] py-2 text-sm shadow-raised-sm', slot?.start === s.start ? 'bg-accent text-night' : 'bg-glass hover:bg-tint/10')}>{s.local.slice(11, 16)}</button>
                ))}
              </div>
            </>
          )}
          <NeuroButton className="self-start" onClick={() => {
            const last = slots.at(-1);
            const next = last ? new Date(Date.parse(`${dayKey(last.local)}T12:00:00Z`) + 86400000).toISOString().slice(0, 10) : null;
            if (next) { setFrom(next); void load(next); }
          }}>{t('أيام لاحقة', 'Later days')}</NeuroButton>
        </NeuroCard>

        <NeuroCard>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void book(); }}>
            <h2 className="font-semibold">{t('بياناتك', 'Your details')}</h2>
            <Field label={t('الاسم', 'Name')}><NeuroInput required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></Field>
            <Field label={t('البريد الإلكتروني', 'Email')}><NeuroInput required type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></Field>
            <Field label={t('الهاتف (اختياري)', 'Phone (optional)')}><NeuroInput type="tel" dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" /></Field>
            {(type.questions ?? []).map((q, i) => (
              <Field key={i} label={q}><NeuroInput value={form.answers[i] ?? ''} onChange={(e) => { const answers = [...form.answers]; answers[i] = e.target.value; setForm({ ...form, answers }); }} /></Field>
            ))}
            <Field label={t('ملاحظات (اختياري)', 'Notes (optional)')}><NeuroTextarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            <NeuroButton type="submit" tone="primary" disabled={!slot || busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {slot ? `${t('احجز', 'Book')} ${when(slot.start, type.timezone, en)}` : t('اختر وقتاً أولاً', 'Pick a time first')}
            </NeuroButton>
          </form>
        </NeuroCard>
      </div>
    </div>
  );
}

/** The guest's own link: see the booking, cancel it, or move it to another free time. */
export function ManageBooking({ token }: { token: string }) {
  const { t, en } = useWsT();
  const [view, setView] = useState<GuestView | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try { setView(await pub<GuestView>(`book/manage/${token}`)); } catch { setMissing(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (missing) return <Empty>{t('الرابط غير صالح.', 'This link is not valid.')}</Empty>;
  if (!view) return <p className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-mist" aria-label={t('يُحمّل', 'Loading')} /></p>;

  return (
    <NeuroCard className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">{view.title}</h1>
      <p className="leading-8">{view.host ? `${t('مع', 'With')} ${view.host} · ` : ''}{when(view.start, view.timezone, en)}</p>
      {view.location && <p className="text-sm">{t('المكان:', 'Where:')} <span dir="auto">{view.location}</span></p>}
      <Note note={note} />
      {view.status === 'cancelled' ? <p className="text-red-300">{t('أُلغي هذا الموعد.', 'This booking was cancelled.')}</p> : (
        <NeuroButton className="self-start" disabled={busy} onClick={async () => {
          if (!confirm(t('إلغاء الموعد؟', 'Cancel the booking?'))) return;
          setBusy(true);
          try { await pub(`book/manage/${token}/cancel`, 'POST', {}); await load(); setNote({ ok: true, text: t('أُلغي الموعد.', 'Booking cancelled.') }); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
          setBusy(false);
        }}>{t('إلغاء الموعد', 'Cancel booking')}</NeuroButton>
      )}
    </NeuroCard>
  );
}
