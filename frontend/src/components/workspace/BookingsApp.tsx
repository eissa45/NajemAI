'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Copy, Loader2, XCircle } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { fmtDate, ws, type Member } from '@/lib/workspace/client';
import { Empty, Field, Note, PageHead, selectClass, useWsT, type T } from './ui';

type BookingType = {
  uuid: string; slug: string; title: string; duration_minutes: number; host_id: number; timezone: string; weekly: Record<string, [string, string][]>;
  location_type: string; location: string | null; email_guest: boolean; active: boolean; public_path: string;
};
type Booking = {
  id: string; status: string; type: { id: string; title: string } | null; start: string; local: string; timezone: string;
  guest: { name: string; email: string | null; phone: string | null }; notes: string | null; source: string; cancel_reason: string | null;
};

const DAYS = (t: T) => [t('الأحد', 'Sun'), t('الاثنين', 'Mon'), t('الثلاثاء', 'Tue'), t('الأربعاء', 'Wed'), t('الخميس', 'Thu'), t('الجمعة', 'Fri'), t('السبت', 'Sat')];
const placeLabel = (p: string, t: T) => ({ online: t('عن بُعد', 'Online'), in_person: t('حضوري', 'In person'), phone: t('هاتف', 'Phone') })[p] ?? p;

/** Booking pages: meeting types with weekly hours, a public link per type, and the upcoming list. */
export function BookingsApp() {
  const { t, en } = useWsT();
  const [types, setTypes] = useState<BookingType[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [form, setForm] = useState({ title: '', duration: '30', from: '09:00', to: '17:00', days: [1, 2, 3, 4, 5], location_type: 'online', location: '', host_id: '', email_guest: false });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [ty, bk] = await Promise.all([ws<{ types: BookingType[]; members: Member[] }>('bookings/types'), ws<{ bookings: Booking[] }>('bookings')]);
    setTypes(ty.types); setMembers(ty.members); setBookings(bk.bookings);
  }, []);
  useEffect(() => { load().catch((e) => setNote({ ok: false, text: messageOf(e) })); }, [load]);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setNote(null);
    try { await work(); setNote({ ok: true, text: done }); await load(); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(false);
  };

  const publicUrl = (ty: BookingType) => `${location.origin}/${en ? 'en' : 'ar'}${ty.public_path}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHead title={t('الحجوزات', 'Bookings')} lead={t('صفحات حجز عامة بساعات عملك. لا يُحجز وقت مرتين، ويُجهّز وكيل الجدولة ملف الاجتماع ومهمة التحضير عند كل حجز.', 'Public booking pages with your working hours. No slot is booked twice, and the scheduling agent prepares a meeting file and a prep task for each booking.')} />
      <Note note={note} />
      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <NeuroCard className="flex flex-col gap-4">
          <h2 className="font-semibold">{t('أنواع المواعيد', 'Meeting types')}</h2>
          <ul className="flex flex-col gap-2">
            {types.map((ty) => (
              <li key={ty.uuid} className="flex flex-wrap items-center gap-2 rounded-[14px] p-3 shadow-well">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{ty.title}</p>
                  <p className="text-xs text-mist">{ty.duration_minutes} {t('دقيقة', 'min')} · {placeLabel(ty.location_type, t)} · {Object.keys(ty.weekly).map((d) => DAYS(t)[Number(d)]).join('، ')}</p>
                </div>
                {!ty.active && <NeuroPill tone="warning">{t('موقوف', 'Paused')}</NeuroPill>}
                <NeuroButton className="min-h-8 px-3" onClick={() => { void navigator.clipboard?.writeText(publicUrl(ty)); setNote({ ok: true, text: t('نُسخ رابط صفحة الحجز.', 'Booking page link copied.') }); }}>
                  <Copy className="h-4 w-4" aria-hidden />{t('نسخ الرابط', 'Copy link')}
                </NeuroButton>
                <NeuroButton className="min-h-8 px-3" disabled={busy} onClick={() => void run(() => ws(`bookings/types/${ty.uuid}`, 'PUT', { active: !ty.active }), ty.active ? t('أُوقفت صفحة الحجز.', 'Booking page paused.') : t('فُعّلت صفحة الحجز.', 'Booking page turned on.'))}>
                  {ty.active ? t('إيقاف', 'Pause') : t('تفعيل', 'Turn on')}
                </NeuroButton>
              </li>
            ))}
            {types.length === 0 && <li><Empty>{t('أنشئ أول نوع موعد ليحصل على صفحة حجز عامة.', 'Create your first meeting type to get a public booking page.')}</Empty></li>}
          </ul>

          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
            e.preventDefault();
            if (!form.title.trim()) return;
            const weekly = Object.fromEntries(form.days.map((d) => [String(d), [[form.from, form.to]]]));
            void run(async () => {
              await ws('bookings/types', 'POST', {
                title: form.title.trim(), duration_minutes: Number(form.duration), weekly, timezone: 'Asia/Dubai',
                location_type: form.location_type, location: form.location || null, email_guest: form.email_guest, ...(form.host_id ? { host_id: Number(form.host_id) } : {}),
              });
              setForm({ ...form, title: '' });
            }, t('أُنشئ نوع الموعد وصفحته العامة.', 'Meeting type and its public page created.'));
          }}>
            <h3 className="font-semibold sm:col-span-2">{t('نوع موعد جديد', 'New meeting type')}</h3>
            <Field label={t('العنوان', 'Title')}><NeuroInput value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('استشارة أولية', 'First consultation')} /></Field>
            <Field label={t('المدة', 'Duration')}>
              <select className={selectClass} value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })}>
                {[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} {t('دقيقة', 'min')}</option>)}
              </select>
            </Field>
            <Field label={t('من الساعة', 'From')}><NeuroInput type="time" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></Field>
            <Field label={t('إلى الساعة', 'To')}><NeuroInput type="time" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>
            <fieldset className="flex flex-wrap gap-2 sm:col-span-2">
              <legend className="mb-1 text-sm text-mist">{t('أيام العمل (توقيت الإمارات)', 'Working days (UAE time)')}</legend>
              {DAYS(t).map((label, d) => (
                <label key={d} className="flex items-center gap-1.5 rounded-full bg-tint/5 px-3 py-1 text-sm">
                  <input type="checkbox" checked={form.days.includes(d)} onChange={(e) => setForm({ ...form, days: e.target.checked ? [...form.days, d] : form.days.filter((x) => x !== d) })} />{label}
                </label>
              ))}
            </fieldset>
            <Field label={t('المكان', 'Place')}>
              <select className={selectClass} value={form.location_type} onChange={(e) => setForm({ ...form, location_type: e.target.value })}>
                {['online', 'in_person', 'phone'].map((p) => <option key={p} value={p}>{placeLabel(p, t)}</option>)}
              </select>
            </Field>
            <Field label={t('رابط الاجتماع أو العنوان (يظهر لصاحب الحجز فقط)', 'Meeting link or address (shown to the guest only)')}><NeuroInput value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
            {members.length > 1 && (
              <Field label={t('المضيف', 'Host')}>
                <select className={selectClass} value={form.host_id} onChange={(e) => setForm({ ...form, host_id: e.target.value })}>
                  <option value="">{t('أنا', 'Me')}</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </Field>
            )}
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={form.email_guest} onChange={(e) => setForm({ ...form, email_guest: e.target.checked })} />
              {t('أرسل للضيف بريد تأكيد (يحتاج ضبط البريد على الخادم)', 'Email the guest a confirmation (needs mail set up on the server)')}
            </label>
            <NeuroButton type="submit" tone="primary" disabled={busy || form.days.length === 0} className="sm:col-span-2">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CalendarPlus className="h-4 w-4" aria-hidden />}{t('إنشاء نوع الموعد', 'Create meeting type')}
            </NeuroButton>
          </form>
        </NeuroCard>

        <NeuroCard className="flex flex-col gap-3 self-start">
          <h2 className="font-semibold">{t('المواعيد القادمة', 'Upcoming bookings')}</h2>
          <ul className="flex flex-col gap-2">
            {bookings.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-[14px] p-3 shadow-well">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{b.guest.name} · {b.type?.title}</p>
                  <p className="text-xs text-mist">{fmtDate(b.start, en)}{b.guest.email ? ` · ${b.guest.email}` : ''}</p>
                  {b.notes && <p className="mt-1 text-xs leading-6">{b.notes}</p>}
                </div>
                {b.status === 'cancelled' ? <NeuroPill tone="danger">{t('ملغى', 'Cancelled')}</NeuroPill> : (
                  <NeuroButton className="min-h-8 px-3" disabled={busy} onClick={() => {
                    const reason = prompt(t('سبب الإلغاء (اختياري)', 'Reason (optional)'));
                    if (reason !== null) void run(() => ws(`bookings/${b.id}/cancel`, 'POST', { reason: reason || null }), t('أُلغي الموعد.', 'Booking cancelled.'));
                  }}><XCircle className="h-4 w-4" aria-hidden />{t('إلغاء', 'Cancel')}</NeuroButton>
                )}
              </li>
            ))}
            {bookings.length === 0 && <li><Empty>{t('لا توجد مواعيد قادمة.', 'No upcoming bookings.')}</Empty></li>}
          </ul>
        </NeuroCard>
      </div>
    </div>
  );
}
