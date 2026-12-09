'use client';

import { useState } from 'react';
import { Loader2, Save, Send } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';
import type { Account, ChannelTestReport, ChannelTestRow } from '@/types/account';

type Text = { ar: string; en: string };

const FIELDS = [
  { key: 'phone', label: { ar: 'رقم الهاتف', en: 'Phone number' }, hint: { ar: 'بالصيغة الدولية', en: 'International format' }, placeholder: '+971501234567', type: 'tel' },
  { key: 'telegram', label: { ar: 'تيليجرام', en: 'Telegram' }, hint: { ar: 'اسم المستخدم', en: 'Username' }, placeholder: '@username', type: 'text' },
  { key: 'contact_email', label: { ar: 'بريد المراسلة', en: 'Contact email' }, hint: { ar: 'إن اختلف عن بريد الدخول', en: 'If different from your sign-in email' }, placeholder: 'name@company.ae', type: 'email' },
  { key: 'memory_url', label: { ar: 'رابط الذاكرة المؤسسية', en: 'Organisation memory link' }, hint: { ar: 'مجلد أو مستند يبدأ بـ https', en: 'A folder or document starting with https' }, placeholder: 'https://', type: 'url' },
] as const;

type Draft = Record<(typeof FIELDS)[number]['key'], string>;

const CHANNEL_NAME: Record<ChannelTestRow['channel'], Text> = {
  email: { ar: 'البريد', en: 'Email' },
  whatsapp: { ar: 'واتساب', en: 'WhatsApp' },
  telegram: { ar: 'تيليجرام', en: 'Telegram' },
};
const STATUS: Record<ChannelTestRow['status'], { label: Text; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  sent: { label: { ar: 'أُرسلت', en: 'Sent' }, tone: 'success' },
  unavailable: { label: { ar: 'غير مفعّل', en: 'Not turned on' }, tone: 'warning' },
  missing: { label: { ar: 'غير مضاف', en: 'Not added' }, tone: 'neutral' },
  failed: { label: { ar: 'تعذر', en: 'Failed' }, tone: 'danger' },
};

/** Where the system reaches this account, and where its organisation memory lives. */
export function ContactChannels({ initial }: { initial: Account | null }) {
  const t = useT();
  const pick = (text: Text) => t(text.ar, text.en);
  const [draft, setDraft] = useState<Draft>({
    phone: initial?.phone ?? '',
    telegram: initial?.telegram ?? '',
    contact_email: initial?.contact_email ?? '',
    memory_url: initial?.memory_url ?? '',
  });
  const [saved, setSaved] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [report, setReport] = useState<ChannelTestRow[] | null>(null);
  const dirty = FIELDS.some(field => draft[field.key].trim() !== saved[field.key]);

  async function test() {
    setTesting(true);
    setNote(null);
    setReport(null);
    try {
      setReport((await call<ChannelTestReport>('/api/account/channels/test', 'POST', {})).channels);
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setTesting(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const saved = await call<Account>('/api/account', 'PUT', draft);
      const next = { phone: saved.phone ?? '', telegram: saved.telegram ?? '', contact_email: saved.contact_email ?? '', memory_url: saved.memory_url ?? '' };
      setDraft(next);
      setSaved(next);
      setNote({ ok: true, text: t('حُفظت بيانات التواصل.', 'Contact details saved.') });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <NeuroCard>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-semibold">{t('بيانات التواصل والذاكرة', 'Contact details and memory')}</h2>
          <p className="mt-2 text-sm leading-7 text-mist">
            {t(
              'القنوات التي يراسلك نجم عليها، والرابط الذي يقرأ منه معلومات منشأتك. اترك ما لا تريده فارغاً.',
              'The channels Najem uses to reach you, and the link it reads your organisation’s information from. Leave blank anything you don’t want.',
            )}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(field => (
            <label key={field.key} className="flex min-w-0 flex-col gap-1.5 text-sm">
              <span className="flex items-baseline gap-2">
                <span className="font-semibold text-ink">{pick(field.label)}</span>
                <span className="truncate text-xs text-mist">{pick(field.hint)}</span>
              </span>
              <NeuroInput
                dir="ltr"
                type={field.type}
                inputMode={field.type === 'tel' ? 'tel' : undefined}
                autoComplete="off"
                placeholder={field.placeholder}
                value={draft[field.key]}
                onChange={event => setDraft(current => ({ ...current, [field.key]: event.target.value }))}
                className="text-start"
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <NeuroButton type="submit" tone="primary" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}
            {t('احفظ البيانات', 'Save details')}
          </NeuroButton>
          <NeuroButton
            onClick={test}
            disabled={testing || busy || dirty}
            title={dirty ? t('احفظ التعديلات أولاً، فالاختبار يستخدم البيانات المحفوظة.', 'Save your changes first; the test uses the saved details.') : undefined}
          >
            {testing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            {t('اختبر القنوات', 'Test channels')}
          </NeuroButton>
          <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
        </div>
        {dirty && <p className="text-xs text-mist">{t('احفظ التعديلات أولاً، فاختبار القنوات يستخدم البيانات المحفوظة.', 'Save your changes first; the channel test uses the saved details.')}</p>}
        {report && (
          <ul className="flex flex-col gap-2" aria-label={t('نتيجة اختبار القنوات', 'Channel test results')}>
            {report.map(row => (
              <li key={row.channel} className="flex flex-col gap-1 rounded-2xl px-4 py-3 shadow-well sm:flex-row sm:items-center sm:gap-3">
                <span className="flex min-w-0 items-center gap-2 sm:w-48 sm:shrink-0">
                  <span className="font-semibold">{pick(CHANNEL_NAME[row.channel])}</span>
                  {row.target && <span dir="ltr" className="truncate text-xs text-mist">{row.target}</span>}
                </span>
                <span className="min-w-0 flex-1 text-sm leading-6 text-mist">{row.message}</span>
                <NeuroPill tone={STATUS[row.status].tone} className="shrink-0 self-start sm:self-center">{pick(STATUS[row.status].label)}</NeuroPill>
              </li>
            ))}
          </ul>
        )}
      </form>
    </NeuroCard>
  );
}
