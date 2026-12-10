'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { NeuroButton, NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { scannedNote, scannedPdfText } from '@/lib/memoryPdf';
import { useLocale } from '@/lib/useT';
import { cn } from '@/lib/utils';
import type { MemoryFiles as Memory } from '@/types/account';
import { MEMORY_EXTENSIONS, MEMORY_MAX_BYTES, type MemoryFileRow } from '@/types/settings';

const COUNTS = { ar: new Intl.NumberFormat('ar-AE-u-nu-latn'), en: new Intl.NumberFormat('en-AE') };
const size = (bytes: number, en: boolean) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} ${en ? 'MB' : 'م.ب'}`
    : `${Math.max(1, Math.round(bytes / 1024))} ${en ? 'KB' : 'ك.ب'}`;

/**
 * The files Najem may read when it answers this account: policies, price lists, templates.
 * A team shares one set, and the plan decides how many it may keep. A plan that does not
 * include them shows what it would take, and any files kept from an earlier plan.
 */
export function MemoryFiles() {
  const locale = useLocale();
  const en = locale === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const COUNT = en ? COUNTS.en : COUNTS.ar;
  const [memory, setMemory] = useState<Memory | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    call<Memory>('/api/account/files').then(setMemory).catch(failure => setNote({ ok: false, text: messageOf(failure) }));
  }, []);

  async function upload(list: FileList | null) {
    let used = memory?.used ?? 0;
    for (const file of Array.from(list ?? [])) {
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!MEMORY_EXTENSIONS.includes(extension)) {
        setNote({ ok: false, text: t(`«${file.name}»: الملفات المقبولة PDF وWord وExcel وPowerPoint والنصوص.`, `“${file.name}”: accepted files are PDF, Word, Excel, PowerPoint and text.`) });
        continue;
      }
      if (file.size > MEMORY_MAX_BYTES) {
        setNote({ ok: false, text: t(`«${file.name}» أكبر من 20 ميغابايت.`, `“${file.name}” is larger than 20 MB.`) });
        continue;
      }
      setUploading(file.name);
      const scan = extension === 'pdf' ? await scannedPdfText(file, label => setUploading(label), locale) : null;
      setUploading(file.name);
      const body = new FormData();
      body.set('file', file);
      if (scan) body.set('text', scan.text);
      const response = await fetch('/api/account/files', { method: 'POST', body }).catch(() => null);
      const data = await response?.json().catch(() => null);
      if (response?.ok && data) {
        used += 1;
        const count = used;
        setMemory(previous => previous && { ...previous, used: count, files: [data as MemoryFileRow, ...previous.files] });
        setNote(
          (data as MemoryFileRow).searchable === false
            ? { ok: false, text: t(`حُفظ «${file.name}»، لكنه PDF لم يُقرأ نصه (محمي بكلمة مرور أو مسح غير واضح)، فلن يقرأ نجم منه. ارفع نسخة أوضح أو نسخة نصية.`, `“${file.name}” was saved, but its text could not be read (password-protected or an unclear scan), so Najem cannot read from it. Upload a clearer or a text version.`) }
            : { ok: true, text: scan ? scannedNote(file.name, scan, locale) : t(`أُضيف «${file.name}» إلى ملفات المنشأة.`, `“${file.name}” added to your organisation files.`) },
        );
      } else {
        setNote({ ok: false, text: data?.error ?? t(`تعذر رفع «${file.name}».`, `“${file.name}” couldn’t be uploaded.`) });
        if (data?.limit === 'files') break;
      }
    }
    setUploading(null);
  }

  async function remove(file: MemoryFileRow) {
    setRemoving(file.id);
    setNote(null);
    try {
      await call(`/api/account/files/${file.id}`, 'DELETE');
      setMemory(previous => previous && { ...previous, used: Math.max(0, previous.used - 1), files: previous.files.filter(f => f.id !== file.id) });
      setNote({ ok: true, text: t(`حُذف «${file.name}».`, `“${file.name}” deleted.`) });
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setRemoving(null);
    }
  }

  const limit = memory?.limit ?? null;
  const included = memory !== null && (limit === null || limit > 0);
  const full = memory !== null && limit !== null && memory.used >= limit;

  return (
    <NeuroCard id="files" className="flex scroll-mt-24 flex-col gap-4">
      <div className="flex items-baseline gap-3">
        <h2 className="min-w-0 flex-1 text-lg font-semibold">{t('ملفات المنشأة وذاكرتها', 'Organisation files and memory')}</h2>
        {memory && included && (
          <span className={cn('shrink-0 whitespace-nowrap text-sm tabular-nums', full ? 'text-red-300' : 'text-mist')}>
            {limit === null ? COUNT.format(memory.used) : t(`${COUNT.format(memory.used)} من ${COUNT.format(limit)}`, `${COUNT.format(memory.used)} of ${COUNT.format(limit)}`)}
          </span>
        )}
      </div>

      {memory && !included && (
        <p className="text-sm leading-7 text-mist">
          {t(
            'ملفات المنشأة وذاكرتها متاحة من باقة الأعمال فأعلى: ترفع سياساتك وقوائم أسعارك ونماذجك، ويقرأ منها نجم عند الإجابة.',
            'Organisation files and memory come with the Business plan and above: upload your policies, price lists and templates, and Najem reads from them when it answers.',
          )}
          {memory.files.length > 0 && t(' الملفات التي رفعتها من قبل محفوظة، لكن نجم لا يقرأ منها في باقتك الحالية.', ' Files you uploaded before are kept, but Najem doesn’t read from them on your current plan.')}
        </p>
      )}
      {included && (
        <p className="text-sm leading-7 text-mist">
          {t(
            'سياساتك وقوائم الأسعار والنماذج والعقود المعتمدة. يقرأ منها نجم عند إجابتك أنت وفريقك فقط، وتُحفظ على الخادم في مكان خاص.',
            'Your policies, price lists, templates and approved contracts. Najem reads from them only when answering you and your team, and they are kept in a private place on the server.',
          )}
        </p>
      )}

      {included && (
        <div className="flex flex-wrap items-center gap-3">
          <NeuroButton onClick={() => picker.current?.click()} disabled={Boolean(uploading) || full}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
            {uploading ? (uploading.endsWith('%') ? uploading : t('جارٍ الرفع', 'Uploading')) : t('ارفع ملفات', 'Upload files')}
          </NeuroButton>
          <span className="min-w-0 flex-1 text-xs leading-6 text-mist">
            {full
              ? t('بلغت حد الملفات في باقتك. احذف ملفاً قديماً أو اختر باقة أعلى.', 'You’ve reached your plan’s file limit. Delete an old file or choose a higher plan.')
              : t('PDF وWord وExcel وPowerPoint والنصوص، حتى 20 ميغابايت للملف.', 'PDF, Word, Excel, PowerPoint and text, up to 20 MB a file.')}
          </span>
          <input
            ref={picker}
            type="file"
            multiple
            accept={MEMORY_EXTENSIONS.map(e => `.${e}`).join(',')}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={event => {
              void upload(event.target.files);
              event.target.value = '';
            }}
          />
        </div>
      )}

      {memory && memory.files.length > 0 && (
        <ul className="flex flex-col gap-2">
          {memory.files.map(file => (
            <li key={file.id} className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm shadow-raised-sm">
              <FileText className="h-4 w-4 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1 truncate" dir="auto">{file.name}</span>
              <span className="hidden shrink-0 whitespace-nowrap text-xs tabular-nums text-mist sm:inline">{size(file.size, en)}</span>
              <a
                href={`/api/account/files/${file.id}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mist hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label={t(`تنزيل ${file.name}`, `Download ${file.name}`)}
              >
                <Download className="h-4 w-4" aria-hidden />
              </a>
              <button
                type="button"
                onClick={() => void remove(file)}
                disabled={removing !== null}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mist hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label={t(`حذف ${file.name}`, `Delete ${file.name}`)}
              >
                {removing === file.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div role="status" className={cn('text-sm', note?.ok ? 'text-accent' : 'text-red-300')}>{note?.text ?? ''}</div>
    </NeuroCard>
  );
}
