'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, AudioLines, Check, ChevronLeft, ChevronRight, Copy, Download, FileText, FolderInput, ListChecks, Loader2, Search } from 'lucide-react';
import { Markdown } from '@/components/chat/Markdown';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { fmtDate, ws } from '@/lib/workspace/client';
import { cn } from '@/lib/utils';
import { Empty, Note, PageHead, useWsT, type T } from './ui';

type Made = { type: 'doc' | 'task' | 'audio' | string; id: string; title: string | null };
export type OutputItem = {
  key: string; origin: 'workflow' | 'workspace'; title: string; source_title: string; kind: string;
  state: 'done' | 'waiting' | 'failed'; trigger: string; created_at: string | null; excerpt: string;
  has_text: boolean; items: Made[]; saved_doc: string | null; format: FileFormat;
};
export type FileFormat = 'pdf' | 'docx' | 'pptx' | 'xlsx';
type Kind = { key: string; ar: string; en: string; count: number };
type Page = { data: OutputItem[]; page: number; last_page: number; total: number; kinds: Kind[]; files?: { available: boolean } };

const FORMAT_LABEL: Record<FileFormat, [string, string]> = {
  pdf: ['تقرير PDF', 'PDF report'], docx: ['مستند Word', 'Word document'], pptx: ['عرض PowerPoint', 'PowerPoint deck'], xlsx: ['جدول Excel', 'Excel sheet'],
};
const FORMATS: FileFormat[] = ['pdf', 'docx', 'pptx', 'xlsx'];

/** When the person last opened the box: newer results are marked, and the saved-workflows button counts them. */
export const OUTPUTS_SEEN_KEY = 'najem.outputs.seen';
export const readSeen = () => {
  try { return Number(localStorage.getItem(OUTPUTS_SEEN_KEY)) || 0; } catch { return 0; }
};

const stateLabel = (s: OutputItem['state'], t: T) => (s === 'failed' ? t('لم يكتمل', 'Did not finish') : s === 'waiting' ? t('ينتظر موافقتك', 'Waiting for your approval') : null);
const triggerLabel = (s: string, t: T) =>
  ({ manual: t('تشغيل يدوي', 'Run by hand'), webhook: t('من رابط خارجي', 'From a webhook'), schedule: t('مجدول', 'Scheduled'),
    'transcript.completed': t('بعد تفريغ تسجيل', 'After a transcript'), 'booking.created': t('بعد حجز جديد', 'After a booking'),
    'voice.command': t('أمر صوتي', 'Voice command'), 'schedule.daily': t('المتابعة اليومية', 'Daily follow-up'),
    'doc.produce_requested': t('من مستند', 'From a document'), 'doc.saved': t('بعد حفظ مستند', 'After a document was saved') })[s] ?? '';

const itemHref = (m: Made, en: boolean) => {
  const base = `/${en ? 'en' : 'ar'}`;
  if (m.type === 'doc') return `${base}/docs?doc=${encodeURIComponent(m.id)}`;
  if (m.type === 'task') return `${base}/projects`;
  return `${base}/voice`;
};
const ItemIcon = ({ type }: { type: string }) => {
  const Icon = type === 'task' ? ListChecks : type === 'audio' ? AudioLines : FileText;
  return <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />;
};

/**
 * Every result the automations produced, on one page: shelves (contracts, invoices, minutes…),
 * a search, and a reader that shows the whole result with copy, download and keep-as-document.
 */
export function OutputsBox() {
  const { t, en } = useWsT();
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Page | null>(null);
  const [open, setOpen] = useState<{ item: OutputItem; body: string } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fetching, setFetching] = useState<FileFormat | null>(null);
  const [moreFormats, setMoreFormats] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // Results newer than the last visit are marked "new" for this visit, then the visit is recorded.
  const seenBefore = useRef<number | null>(null);
  const reader = useRef<HTMLDivElement>(null);

  const load = useCallback(async (k: string, q: string, p: number) => {
    const params = new URLSearchParams({ page: String(p) });
    if (k) params.set('kind', k);
    if (q.trim()) params.set('q', q.trim());
    try {
      setResult(await ws<Page>(`outputs?${params}`));
      setNote(null);
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
  }, []);

  useEffect(() => {
    if (seenBefore.current === null) {
      seenBefore.current = readSeen();
      try { localStorage.setItem(OUTPUTS_SEEN_KEY, String(Date.now())); } catch { /* private mode: nothing is marked */ }
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(kind, query, page), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, kind, query, page]);

  const show = async (item: OutputItem) => {
    setOpening(item.key); setCopied(false); setNote(null); setMoreFormats(false);
    try {
      const full = await ws<{ item: OutputItem; body: string }>(`outputs/${item.key}`);
      setOpen(full);
      // On a phone the reader sits under the list: bring it into view.
      requestAnimationFrame(() => reader.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); } finally { setOpening(null); }
  };

  const copy = async () => {
    if (!open) return;
    try { await navigator.clipboard.writeText(open.body); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setNote({ ok: false, text: t('تعذّر النسخ من المتصفح.', 'The browser did not allow copying.') }); }
  };

  // The result as a file, built on Najem's server: its own format by default, any other on request.
  const download = async (format: FileFormat) => {
    if (!open) return;
    setFetching(format); setNote(null);
    try {
      const response = await fetch(`/api/ws/outputs/${open.item.key}/file?format=${format}`, { cache: 'no-store' });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(typeof data?.error === 'string' ? data.error : t('تعذّر تجهيز الملف الآن.', 'The file could not be prepared right now.'));
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${open.item.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'najem-output'}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMoreFormats(false);
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); } finally { setFetching(null); }
  };

  const keep = async () => {
    if (!open) return;
    setBusy(true); setNote(null);
    try {
      const saved = await ws<{ doc: string; existing: boolean }>(`outputs/${open.item.key}/save`, 'POST', {});
      const item = { ...open.item, saved_doc: saved.doc, items: [{ type: 'doc', id: saved.doc, title: open.item.title }] };
      setOpen({ ...open, item });
      setResult((r) => r && { ...r, data: r.data.map((row) => (row.key === item.key ? item : row)) });
      setNote({ ok: true, text: saved.existing ? t('هذه النتيجة محفوظة من قبل في المستندات.', 'This result was already kept in Documents.') : t('حُفظت في المستندات، داخل مجلد «صندوق المخرجات».', 'Kept in Documents, in the “Outputs box” folder.') });
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); } finally { setBusy(false); }
  };

  const isNew = (item: OutputItem) => !!seenBefore.current && !!item.created_at && new Date(item.created_at).getTime() > seenBefore.current;
  const kinds = result?.kinds ?? [];
  const filesReady = !!result?.files?.available;
  const all = kinds.reduce((sum, k) => sum + k.count, 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title={t('صندوق المخرجات', 'Outputs box')}
        lead={t('كل ما أنتجته الأتمتة في مكان واحد: العقود والفواتير والمحاضر والتقارير والمهام. افتح أي نتيجة لتقرأها كاملة، ثم انسخها أو نزّلها أو احفظها في المستندات.', 'Everything your automations produced, in one place: contracts, invoices, minutes, reports and tasks. Open a result to read it in full, then copy it, download it or keep it in Documents.')}
        actions={<Link href={`/${en ? 'en' : 'ar'}/saved-workflows`} className="inline-flex min-h-10 items-center gap-2 rounded-[14px] px-3 text-sm text-mist shadow-raised-sm hover:text-ink"><ArrowRight className="h-4 w-4 ltr:rotate-180" aria-hidden />{t('سير العمل المحفوظ', 'Saved workflows')}</Link>}
      />

      <div className="flex flex-col gap-3">
        <label className="relative block max-w-md">
          <span className="sr-only">{t('ابحث في المخرجات', 'Search the outputs')}</span>
          <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-mist" aria-hidden />
          <NeuroInput value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder={t('ابحث: اسم مورد، رقم فاتورة، بند…', 'Search: a supplier, an invoice number, a clause…')} className="ps-9" />
        </label>
        <div role="tablist" aria-label={t('الأرفف', 'Shelves')} className="relative flex gap-2 overflow-x-auto pb-1">
          {[{ key: '', ar: 'الكل', en: 'All', count: all }, ...kinds.filter((k) => k.count > 0 || k.key === kind)].map((k) => (
            <button
              key={k.key || 'all'}
              role="tab"
              aria-selected={kind === k.key}
              onClick={() => { setKind(k.key); setPage(1); }}
              className={cn(
                'inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                kind === k.key ? 'bg-accent text-white shadow-raised-sm' : 'text-mist shadow-raised-sm hover:text-ink',
              )}
            >
              {en ? k.en : k.ar}
              <span className="tabular-nums opacity-80">{k.count}</span>
            </button>
          ))}
        </div>
      </div>

      <Note note={note} />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          {!result && !note && <p className="py-6 text-center text-sm text-mist">{t('جارٍ التحميل…', 'Loading…')}</p>}
          {result?.total === 0 && (
            <Empty>
              {query || kind
                ? t('لا توجد نتيجة تطابق هذا البحث.', 'No result matches this search.')
                : t('لم تُنتج الأتمتة شيئاً بعد. شغّل سير عمل محفوظاً أو فعّل أتمتة، وستظهر نتائجها هنا.', 'Your automations haven’t produced anything yet. Run a saved workflow or switch on an automation, and its results appear here.')}
            </Empty>
          )}
          <ul className="flex flex-col gap-2">
            {result?.data.map((item) => {
              const label = stateLabel(item.state, t);
              const selected = open?.item.key === item.key;
              return (
                <li key={item.key}>
                  <button
                    onClick={() => void show(item)}
                    aria-current={selected || undefined}
                    className={cn(
                      'flex w-full min-w-0 flex-col gap-1.5 rounded-2xl p-3 text-start transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      selected ? 'shadow-well' : 'shadow-raised-sm hover:shadow-raised',
                    )}
                  >
                    <span className="flex w-full min-w-0 items-center gap-2">
                      {isNew(item) && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-label={t('جديد', 'New')} />}
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink" dir="auto">{item.title}</span>
                      {opening === item.key && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-mist" aria-hidden />}
                    </span>
                    <span className="flex w-full min-w-0 items-center gap-2 text-xs text-mist">
                      <span className="min-w-0 flex-1 truncate">{item.source_title}</span>
                      <span className="shrink-0 tabular-nums">{fmtDate(item.created_at, en)}</span>
                    </span>
                    {item.excerpt && <span className="line-clamp-2 text-xs leading-6 text-mist" dir="auto">{item.excerpt}</span>}
                    {(label || item.items.length > 0) && (
                      <span className="flex flex-wrap items-center gap-1.5">
                        {label && <NeuroPill tone={item.state === 'failed' ? 'danger' : 'warning'}>{label}</NeuroPill>}
                        {item.items.slice(0, 3).map((m) => (
                          <span key={m.type + m.id} className="inline-flex max-w-[12rem] items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-mist shadow-well">
                            <ItemIcon type={m.type} /><span className="truncate">{m.title ?? (m.type === 'audio' ? t('ملف صوتي', 'Audio') : t('عنصر', 'Item'))}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {result && result.last_page > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm text-mist">
              <NeuroButton aria-label={t('الصفحة السابقة', 'Previous page')} className="h-9 w-9 px-0" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronRight className="h-4 w-4 ltr:rotate-180" /></NeuroButton>
              <span className="tabular-nums">{t(`${result.page} من ${result.last_page}`, `${result.page} of ${result.last_page}`)}</span>
              <NeuroButton aria-label={t('الصفحة التالية', 'Next page')} className="h-9 w-9 px-0" disabled={page >= result.last_page} onClick={() => setPage(page + 1)}><ChevronLeft className="h-4 w-4 ltr:rotate-180" /></NeuroButton>
            </div>
          )}
        </div>

        <div ref={reader} className="min-w-0 scroll-mt-24 lg:sticky lg:top-24">
          {open ? (
            <NeuroCard className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
              <header className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold leading-8" dir="auto">{open.item.title}</h2>
                <p className="text-xs text-mist">
                  {[open.item.source_title, triggerLabel(open.item.trigger, t), fmtDate(open.item.created_at, en)].filter(Boolean).join(t('، ', ', '))}
                </p>
              </header>
              <div className="flex flex-wrap gap-2">
                <NeuroButton className="min-h-9 px-3 text-xs" onClick={() => void copy()} disabled={!open.body}>
                  {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}{copied ? t('نُسخ', 'Copied') : t('انسخ النص', 'Copy text')}
                </NeuroButton>
                {filesReady && (
                  <>
                    <NeuroButton tone="primary" className="min-h-9 px-3 text-xs" onClick={() => void download(open.item.format)} disabled={!!fetching}>
                      {fetching === open.item.format ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
                      {t(`نزّل ${FORMAT_LABEL[open.item.format][0]}`, `Download ${FORMAT_LABEL[open.item.format][1]}`)}
                    </NeuroButton>
                    <NeuroButton className="min-h-9 px-3 text-xs" aria-expanded={moreFormats} onClick={() => setMoreFormats((v) => !v)}>
                      {t('صيغة أخرى', 'Other format')}
                    </NeuroButton>
                  </>
                )}
                {open.item.origin === 'workflow' && !open.item.saved_doc && open.item.has_text && (
                  <NeuroButton tone="primary" className="min-h-9 px-3 text-xs" onClick={() => void keep()} disabled={busy}>
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FolderInput className="h-3.5 w-3.5" aria-hidden />}{t('احفظ في المستندات', 'Keep in Documents')}
                  </NeuroButton>
                )}
                {open.item.items.map((m) => (
                  <Link key={m.type + m.id} href={itemHref(m, en)} className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[14px] px-3 text-xs text-accent shadow-raised-sm hover:text-ink">
                    <ItemIcon type={m.type} />
                    <span className="truncate">{m.type === 'doc' ? t('افتح المستند', 'Open document') : m.type === 'task' ? t('افتح المهام', 'Open tasks') : t('استمع في استوديو الصوت', 'Listen in Voice studio')}</span>
                  </Link>
                ))}
              </div>
              {filesReady && moreFormats && (
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('صيغ أخرى', 'Other formats')}>
                  {FORMATS.filter((f) => f !== open.item.format).map((f) => (
                    <NeuroButton key={f} className="min-h-9 px-3 text-xs" onClick={() => void download(f)} disabled={!!fetching}>
                      {fetching === f && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}{t(FORMAT_LABEL[f][0], FORMAT_LABEL[f][1])}
                    </NeuroButton>
                  ))}
                </div>
              )}
              <div className="relative max-h-[70dvh] min-w-0 overflow-y-auto rounded-2xl p-3 text-sm shadow-well sm:p-4 [&_p]:leading-7" dir="auto">
                {open.body ? <Markdown text={open.body} /> : <p className="text-mist">{t('لا يوجد نص في هذه النتيجة.', 'This result has no text.')}</p>}
              </div>
            </NeuroCard>
          ) : (
            result && result.total > 0 && (
              <div className="hidden rounded-2xl px-6 py-16 text-center text-sm leading-7 text-mist shadow-well lg:block">
                {t('اختر نتيجة من القائمة لتقرأها كاملة هنا.', 'Pick a result from the list to read it in full here.')}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
