'use client';

import { useCallback, useEffect, useState } from 'react';
import { FilePlus2, History, Link2, Loader2, Pencil, Save, Search, Trash2, Volume2, X } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { fmtDate, newKey, ws } from '@/lib/workspace/client';
import { toMarkdown } from '@/lib/workspace/markdown';
import { cn } from '@/lib/utils';
import { DocBody, Empty, Note, PageHead, useWsT } from './ui';

type DocSummary = { uuid: string; title: string; tags: string[]; visibility: string; source: string; version: number; updated_at: string; snippet?: string };
type DocFull = DocSummary & {
  content: unknown; can_edit: boolean; children: { uuid: string; title: string }[]; backlinks: { uuid: string; title: string }[];
  share_links: { id: number; expires_at: string | null; views?: number }[]; links: { type: string; id: string; title: string }[];
};
type Version = { id: number; version: number; title: string; reason: string | null; author: string | null; created_at: string };

/** Knowledge and documents: search, read, write in Markdown, versions, share links, read aloud. */
export function DocsApp({ initial }: { initial?: string | null }) {
  const { t, en } = useWsT();
  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [open, setOpen] = useState<DocFull | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', markdown: '', tags: '' });
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (q = query, tg = tag) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    else if (tg) params.set('tag', tg);
    try {
      setDocs((await ws<{ docs: DocSummary[] }>(`docs${params.size ? `?${params}` : ''}`)).docs);
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
  }, [query, tag]);

  const show = useCallback(async (uuid: string) => {
    setNote(null); setVersions(null); setEditing(false);
    try { setOpen(await ws<DocFull>(`docs/${uuid}`)); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
  }, []);

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A link to a document (?doc=) opens it, also when the screen was already on and only the link changed.
  useEffect(() => { if (initial) void show(initial); }, [initial, show]);

  const tags = Array.from(new Set(docs.flatMap((d) => d.tags))).sort();

  const startEdit = (doc: DocFull | null) => {
    setDraft(doc ? { title: doc.title, markdown: toMarkdown(doc.content as never), tags: doc.tags.join('، ') } : { title: '', markdown: '', tags: '' });
    if (!doc) setOpen(null);
    setEditing(true); setNote(null);
  };

  const save = async () => {
    setBusy(true); setNote(null);
    const tagList = draft.tags.split(/[،,]/).map((s) => s.trim()).filter(Boolean);
    try {
      if (open) {
        await ws(`docs/${open.uuid}`, 'PUT', { title: draft.title, markdown: draft.markdown, tags: tagList, base_version: open.version, mark_version: true });
        await show(open.uuid);
      } else {
        const made = await ws<DocFull>('docs', 'POST', { title: draft.title || t('بلا عنوان', 'Untitled'), markdown: draft.markdown, tags: tagList });
        setOpen(made);
      }
      setEditing(false);
      setNote({ ok: true, text: t('حُفظ المستند.', 'Document saved.') });
      void load();
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(false);
  };

  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setNote(null);
    try { await work(); setNote({ ok: true, text: done }); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title={t('المستندات والمعرفة', 'Documents and knowledge')}
        lead={t('مستندات الفريق في مكان واحد. يبحث فيها وكيل المعرفة، ويكتب فيها المحاضر وملفات الاجتماعات تلقائياً.', 'Your team’s documents in one place. The knowledge agent searches them, and automations write minutes and meeting files here.')}
        actions={<NeuroButton tone="primary" onClick={() => startEdit(null)}><FilePlus2 className="h-4 w-4" aria-hidden />{t('مستند جديد', 'New document')}</NeuroButton>}
      />
      <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
        <NeuroCard className="flex flex-col gap-3 self-start">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(query, null); setTag(null); }}>
            <NeuroInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('ابحث في المستندات', 'Search documents')} aria-label={t('ابحث في المستندات', 'Search documents')} />
            <NeuroButton type="submit" aria-label={t('بحث', 'Search')}><Search className="h-4 w-4" aria-hidden /></NeuroButton>
          </form>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tg) => (
                <button key={tg} type="button" onClick={() => { const next = tag === tg ? null : tg; setTag(next); setQuery(''); void load('', next); }}
                  className={cn('rounded-full px-2.5 py-1 text-xs', tag === tg ? 'bg-accent/15 text-accent' : 'bg-tint/5 text-mist hover:text-ink')}>{tg}</button>
              ))}
            </div>
          )}
          <ul className="relative flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
            {docs.map((d) => (
              <li key={d.uuid}>
                <button type="button" onClick={() => void show(d.uuid)} className={cn('w-full rounded-[12px] px-3 py-2 text-start text-sm', open?.uuid === d.uuid ? 'bg-accent/10 text-accent' : 'hover:bg-tint/5')}>
                  <span className="block truncate font-medium">{d.title}</span>
                  <span className="block truncate text-xs text-mist">{d.snippet ?? fmtDate(d.updated_at, en)}</span>
                </button>
              </li>
            ))}
            {docs.length === 0 && <li><Empty>{t('لا توجد مستندات بعد.', 'No documents yet.')}</Empty></li>}
          </ul>
        </NeuroCard>

        <NeuroCard className="flex min-w-0 flex-col gap-4">
          <Note note={note} />
          {editing ? (
            <>
              <NeuroInput value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder={t('العنوان', 'Title')} aria-label={t('العنوان', 'Title')} />
              <NeuroTextarea rows={18} value={draft.markdown} onChange={(e) => setDraft({ ...draft, markdown: e.target.value })} aria-label={t('النص', 'Text')}
                placeholder={t('اكتب هنا. # عنوان، - قائمة، - [ ] مهمة، **عريض**، | جدول |', 'Write here. # heading, - list, - [ ] task, **bold**, | table |')} />
              <NeuroInput value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder={t('وسوم مفصولة بفواصل (مثل: للنشر)', 'Tags, comma separated (e.g. للنشر)')} aria-label={t('الوسوم', 'Tags')} />
              <div className="flex flex-wrap gap-2">
                <NeuroButton tone="primary" disabled={busy} onClick={() => void save()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}{t('حفظ', 'Save')}</NeuroButton>
                <NeuroButton onClick={() => setEditing(false)}><X className="h-4 w-4" aria-hidden />{t('إلغاء', 'Cancel')}</NeuroButton>
              </div>
            </>
          ) : open ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-xl font-semibold">{open.title}</h2>
                  <p className="text-xs text-mist">{t('النسخة', 'Version')} {open.version} · {fmtDate(open.updated_at, en)}{open.source === 'automation' ? ` · ${t('أنشأته الأتمتة', 'made by an automation')}` : ''}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {open.can_edit && <NeuroButton onClick={() => startEdit(open)}><Pencil className="h-4 w-4" aria-hidden />{t('تحرير', 'Edit')}</NeuroButton>}
                  <NeuroButton disabled={busy} onClick={() => void act(async () => {
                    const voice = (await ws<{ voices: { id: string }[] }>('voice')).voices[0]?.id;
                    if (!voice) throw new Error(t('لا يوجد صوت مرخّص متاح على الخادم.', 'No licensed voice is available on the server.'));
                    await ws('voice', 'POST', { doc: open.uuid, voice, title: open.title, idempotency_key: newKey() });
                  }, t('بدأت القراءة بالصوت. تجدها في استوديو الصوت.', 'Reading aloud started. Find it in the voice studio.'))}>
                    <Volume2 className="h-4 w-4" aria-hidden />{t('اقرأه بالصوت', 'Read aloud')}
                  </NeuroButton>
                  <NeuroButton onClick={async () => setVersions((await ws<{ versions: Version[] }>(`docs/${open.uuid}/versions`)).versions)}><History className="h-4 w-4" aria-hidden />{t('النسخ', 'Versions')}</NeuroButton>
                  <NeuroButton disabled={busy} onClick={() => void act(async () => {
                    const link = await ws<{ token: string }>(`docs/${open.uuid}/links`, 'POST', { days: 7 });
                    const url = `${location.origin}/${en ? 'en' : 'ar'}/shared/doc/${link.token}`;
                    await navigator.clipboard?.writeText(url).catch(() => undefined);
                    await show(open.uuid);
                  }, t('نُسخ رابط مشاركة صالح 7 أيام.', 'A 7-day share link was copied.'))}><Link2 className="h-4 w-4" aria-hidden />{t('رابط مشاركة', 'Share link')}</NeuroButton>
                  {open.can_edit && (
                    <NeuroButton aria-label={t('حذف', 'Delete')} disabled={busy} onClick={() => { if (confirm(t('حذف هذا المستند؟', 'Delete this document?'))) void act(async () => { await ws(`docs/${open.uuid}`, 'DELETE'); setOpen(null); await load(); }, t('حُذف المستند.', 'Document deleted.')); }}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </NeuroButton>
                  )}
                </div>
              </div>
              {open.tags.length > 0 && <div className="flex flex-wrap gap-1.5">{open.tags.map((tg) => <NeuroPill key={tg}>{tg}</NeuroPill>)}</div>}
              <DocBody doc={open.content as never} />
              {versions && (
                <section className="rounded-[14px] p-3 shadow-well">
                  <h3 className="mb-2 font-semibold">{t('النسخ السابقة', 'Earlier versions')}</h3>
                  <ul className="flex flex-col gap-1 text-sm">
                    {versions.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 flex-1 truncate">{t('نسخة', 'Version')} {v.version} · {v.author ?? '—'} · {fmtDate(v.created_at, en)}</span>
                        {open.can_edit && <NeuroButton className="min-h-8 px-3" onClick={() => void act(async () => { setOpen(await ws<DocFull>(`docs/${open.uuid}/versions/${v.id}/restore`, 'POST')); setVersions(null); }, t('استُرجعت النسخة.', 'Version restored.'))}>{t('استرجاع', 'Restore')}</NeuroButton>}
                      </li>
                    ))}
                    {versions.length === 0 && <li className="text-mist">{t('لا توجد نسخ سابقة.', 'No earlier versions.')}</li>}
                  </ul>
                </section>
              )}
              {(open.links.length > 0 || open.backlinks.length > 0) && (
                <section className="text-sm">
                  <h3 className="mb-1 font-semibold">{t('مرتبط بـ', 'Linked to')}</h3>
                  <ul className="flex flex-wrap gap-2">
                    {open.links.map((l) => <li key={l.type + l.id}><NeuroPill tone="info">{l.title}</NeuroPill></li>)}
                    {open.backlinks.map((b) => <li key={b.uuid}><button type="button" className="text-accent underline" onClick={() => void show(b.uuid)}>{b.title}</button></li>)}
                  </ul>
                </section>
              )}
            </>
          ) : (
            <Empty>{t('اختر مستنداً من القائمة أو أنشئ مستنداً جديداً.', 'Pick a document from the list or create a new one.')}</Empty>
          )}
        </NeuroCard>
      </div>
    </div>
  );
}
