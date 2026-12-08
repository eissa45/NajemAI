'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { NeuroButton, NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { cn } from '@/lib/utils';
import type { MemoryFiles as Memory } from '@/types/account';
import { MEMORY_EXTENSIONS, MEMORY_MAX_BYTES, type MemoryFileRow } from '@/types/settings';

const COUNT = new Intl.NumberFormat('ar-AE-u-nu-latn');
const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} م.ب` : `${Math.max(1, Math.round(bytes / 1024))} ك.ب`);

/**
 * The files Najem may read when it answers this account: policies, price lists, templates.
 * A team shares one set, and the plan decides how many it may keep. A plan that does not
 * include them shows what it would take, and any files kept from an earlier plan.
 */
export function MemoryFiles() {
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
        setNote({ ok: false, text: `«${file.name}»: الملفات المقبولة PDF وWord وExcel وPowerPoint والنصوص.` });
        continue;
      }
      if (file.size > MEMORY_MAX_BYTES) {
        setNote({ ok: false, text: `«${file.name}» أكبر من 20 ميغابايت.` });
        continue;
      }
      setUploading(file.name);
      const body = new FormData();
      body.set('file', file);
      const response = await fetch('/api/account/files', { method: 'POST', body }).catch(() => null);
      const data = await response?.json().catch(() => null);
      if (response?.ok && data) {
        used += 1;
        const count = used;
        setMemory(previous => previous && { ...previous, used: count, files: [data as MemoryFileRow, ...previous.files] });
        setNote({ ok: true, text: `أُضيف «${file.name}» إلى ملفات المنشأة.` });
      } else {
        setNote({ ok: false, text: data?.error ?? `تعذر رفع «${file.name}».` });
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
      setNote({ ok: true, text: `حُذف «${file.name}».` });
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
        <h2 className="min-w-0 flex-1 text-lg font-semibold">ملفات المنشأة وذاكرتها</h2>
        {memory && included && (
          <span className={cn('shrink-0 whitespace-nowrap text-sm tabular-nums', full ? 'text-red-300' : 'text-mist')}>
            {limit === null ? COUNT.format(memory.used) : `${COUNT.format(memory.used)} من ${COUNT.format(limit)}`}
          </span>
        )}
      </div>

      {memory && !included && (
        <p className="text-sm leading-7 text-mist">
          ملفات المنشأة وذاكرتها متاحة من باقة الأعمال فأعلى: ترفع سياساتك وقوائم أسعارك ونماذجك، ويقرأ منها نجم عند الإجابة.
          {memory.files.length > 0 && ' الملفات التي رفعتها من قبل محفوظة، لكن نجم لا يقرأ منها في باقتك الحالية.'}
        </p>
      )}
      {included && (
        <p className="text-sm leading-7 text-mist">
          سياساتك وقوائم الأسعار والنماذج والعقود المعتمدة. يقرأ منها نجم عند إجابتك أنت وفريقك فقط، وتُحفظ على الخادم في مكان خاص.
        </p>
      )}

      {included && (
        <div className="flex flex-wrap items-center gap-3">
          <NeuroButton onClick={() => picker.current?.click()} disabled={Boolean(uploading) || full}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
            {uploading ? 'جارٍ الرفع' : 'ارفع ملفات'}
          </NeuroButton>
          <span className="min-w-0 flex-1 text-xs leading-6 text-mist">
            {full ? 'بلغت حد الملفات في باقتك. احذف ملفاً قديماً أو اختر باقة أعلى.' : 'PDF وWord وExcel وPowerPoint والنصوص، حتى 20 ميغابايت للملف.'}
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
              <span className="hidden shrink-0 whitespace-nowrap text-xs tabular-nums text-mist sm:inline">{size(file.size)}</span>
              <a
                href={`/api/account/files/${file.id}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mist hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label={`تنزيل ${file.name}`}
              >
                <Download className="h-4 w-4" aria-hidden />
              </a>
              <button
                type="button"
                onClick={() => void remove(file)}
                disabled={removing !== null}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mist hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label={`حذف ${file.name}`}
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
