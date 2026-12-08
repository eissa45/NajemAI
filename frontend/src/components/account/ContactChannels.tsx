'use client';

import { useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import type { Account } from '@/types/account';

const FIELDS = [
  { key: 'phone', label: 'رقم الهاتف', hint: 'بالصيغة الدولية', placeholder: '+971501234567', type: 'tel' },
  { key: 'telegram', label: 'تيليجرام', hint: 'اسم المستخدم', placeholder: '@username', type: 'text' },
  { key: 'contact_email', label: 'بريد المراسلة', hint: 'إن اختلف عن بريد الدخول', placeholder: 'name@company.ae', type: 'email' },
  { key: 'memory_url', label: 'رابط الذاكرة المؤسسية', hint: 'مجلد أو مستند يبدأ بـ https', placeholder: 'https://', type: 'url' },
] as const;

type Draft = Record<(typeof FIELDS)[number]['key'], string>;

/** Where the system reaches this account, and where its organisation memory lives. */
export function ContactChannels({ initial }: { initial: Account | null }) {
  const [draft, setDraft] = useState<Draft>({
    phone: initial?.phone ?? '',
    telegram: initial?.telegram ?? '',
    contact_email: initial?.contact_email ?? '',
    memory_url: initial?.memory_url ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const saved = await call<Account>('/api/account', 'PUT', draft);
      setDraft({ phone: saved.phone ?? '', telegram: saved.telegram ?? '', contact_email: saved.contact_email ?? '', memory_url: saved.memory_url ?? '' });
      setNote({ ok: true, text: 'حُفظت بيانات التواصل.' });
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
          <h2 className="text-lg font-semibold">بيانات التواصل والذاكرة</h2>
          <p className="mt-2 text-sm leading-7 text-mist">
            القنوات التي يراسلك نجم عليها، والرابط الذي يقرأ منه معلومات منشأتك. اترك ما لا تريده فارغاً.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(field => (
            <label key={field.key} className="flex min-w-0 flex-col gap-1.5 text-sm">
              <span className="flex items-baseline gap-2">
                <span className="font-semibold text-ink">{field.label}</span>
                <span className="truncate text-xs text-mist">{field.hint}</span>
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
            احفظ البيانات
          </NeuroButton>
          <span role="status" className={note?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{note?.text ?? ''}</span>
        </div>
      </form>
    </NeuroCard>
  );
}
