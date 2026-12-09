'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, FileDown, Loader2 } from 'lucide-react';
import { DocPage, SlideView } from '@/components/chat/DesignViews';
import { documentTitle, parseBlocks } from '@/lib/chat/blocks';
import { parseSlides, type Slide } from '@/lib/chat/slides';
import { DOC_THEMES, SAMPLE_DECK, SAMPLE_DOCUMENT, SLIDE_THEMES, docTheme, slideTheme } from '@/lib/chat/themes';
import { cn } from '@/lib/utils';
import { useT } from '@/lib/useT';

const STORAGE_KEY = 'najem-designs-v1';
const CHANGED = 'najem-designs-changed';

type Choice = { slides: string; documents: string };

function read(): Choice {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return { slides: slideTheme(value.slides).id, documents: docTheme(value.documents).id };
  } catch {
    return { slides: SLIDE_THEMES[0].id, documents: DOC_THEMES[0].id };
  }
}

/** The design chosen for decks and for documents, kept on this device and shared across the page. */
export function useDesigns() {
  const [choice, setChoice] = useState<Choice>({ slides: SLIDE_THEMES[0].id, documents: DOC_THEMES[0].id });
  useEffect(() => {
    setChoice(read());
    const sync = () => setChoice(read());
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, []);
  const choose = useCallback((kind: keyof Choice, id: string) => {
    const next = { ...read(), [kind]: id };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage full: the choice still holds for this visit */
    }
    setChoice(next);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return { choice, choose };
}

type Format = 'pptx' | 'docx' | 'pdf';
const FORMAT_LABEL: Record<Format, string> = { pptx: 'PowerPoint', docx: 'Word', pdf: 'PDF' };

/** Download buttons for one deck or document, in the chosen design. */
export function ExportButtons({ kind, content, className }: { kind: 'slides' | 'documents'; content: string; className?: string }) {
  const { choice } = useDesigns();
  const t = useT();
  const [busy, setBusy] = useState<Format | null>(null);
  const [failed, setFailed] = useState(false);
  const formats: Format[] = kind === 'slides' ? ['pptx', 'pdf'] : ['docx', 'pdf'];

  async function run(format: Format) {
    setBusy(format);
    setFailed(false);
    try {
      const exporter = await import('@/lib/chat/export');
      if (kind === 'slides') {
        const slides = parseSlides(content);
        const title = slides[0]?.title.replace(/\*\*/g, '') || t('عرض نجم', 'Najem deck');
        const theme = slideTheme(choice.slides);
        if (format === 'pptx') await exporter.downloadPptx(slides, theme, title);
        else await exporter.printSlides(slides, theme, title);
      } else {
        const blocks = parseBlocks(content);
        const title = documentTitle(blocks, t('مستند نجم', 'Najem document'));
        const theme = docTheme(choice.documents);
        if (format === 'docx') await exporter.downloadDocx(blocks, theme, title);
        else await exporter.printDocument(blocks, theme, title);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)}>
      {formats.map(format => (
        <button
          key={format}
          type="button"
          onClick={() => void run(format)}
          disabled={busy !== null}
          title={format === 'pdf' ? t('تُفتح نافذة الطباعة: اختر «حفظ بتنسيق PDF»', 'The print window opens: choose "Save as PDF"') : undefined}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-tint/[0.06] hover:text-ink disabled:opacity-60"
        >
          {busy === format ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileDown className="h-3.5 w-3.5" aria-hidden />}
          {FORMAT_LABEL[format]}
        </button>
      ))}
      {failed && <span role="status" className="text-red-300">{t('تعذر تجهيز الملف. حاول مرة أخرى.', 'The file could not be prepared. Please try again.')}</span>}
    </span>
  );
}

const SAMPLE_SLIDES: Slide[] = parseSlides(SAMPLE_DECK);
const SAMPLE_BLOCKS = parseBlocks(SAMPLE_DOCUMENT);

/** The designs on offer before a conversation starts: pick one, or download it as a ready template. */
export function DesignGallery({ kind }: { kind: 'slides' | 'documents' }) {
  const { choice, choose } = useDesigns();
  const t = useT();
  const themes = kind === 'slides' ? SLIDE_THEMES : DOC_THEMES;
  const selected = kind === 'slides' ? choice.slides : choice.documents;
  const current = themes.find(t => t.id === selected) ?? themes[0];

  return (
    <section aria-labelledby={`designs-${kind}`} className="w-full max-w-3xl text-start">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`designs-${kind}`} className="text-sm font-semibold text-ink">
          {kind === 'slides' ? t('تصميم العرض', 'Deck design') : t('تصميم المستند', 'Document design')}
        </h2>
        <p className="text-xs text-mist">{t('يُطبَّق على ما يكتبه نجم وعلى الملفات التي تنزّلها', 'Used for what Najem writes and for the files you download')}</p>
      </div>
      <div role="radiogroup" aria-label={kind === 'slides' ? t('تصميم العرض', 'Deck design') : t('تصميم المستند', 'Document design')} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {themes.map(theme => {
          const on = theme.id === selected;
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => choose(kind, theme.id)}
              className={cn(
                'group flex flex-col gap-2 rounded-[14px] p-1.5 text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                on ? 'bg-tint/[0.08] ring-1 ring-accent/70' : 'hover:bg-tint/[0.05]',
              )}
            >
              <span className="block overflow-hidden rounded-[10px]" aria-hidden>
                {kind === 'slides' ? (
                  <SlideView theme={SLIDE_THEMES.find(t => t.id === theme.id)!} slides={SAMPLE_SLIDES} index={0} />
                ) : (
                  <span className="block aspect-[3/4] overflow-hidden" style={{ background: DOC_THEMES.find(t => t.id === theme.id)!.paper }}>
                    <span className="block origin-top-right ltr:origin-top-left scale-[0.42]" style={{ width: '238%' }}>
                      <DocPage theme={DOC_THEMES.find(t => t.id === theme.id)!} blocks={SAMPLE_BLOCKS.slice(0, 6)} />
                    </span>
                  </span>
                )}
              </span>
              <span className="flex items-center gap-1.5 px-1">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{t(theme.name, theme.name_en)}</span>
                {on && <Check className="h-4 w-4 shrink-0 text-accent" aria-hidden />}
              </span>
              <span className="-mt-1 truncate px-1 pb-1 text-xs text-mist">{t(theme.use, theme.use_en)}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist">
        <span>{t(`نزّل «${current.name}» نموذجاً جاهزاً للتعديل:`, `Download "${current.name_en}" as a ready template to edit:`)}</span>
        <ExportButtons kind={kind} content={kind === 'slides' ? SAMPLE_DECK : SAMPLE_DOCUMENT} />
      </div>
    </section>
  );
}

/** A compact design switcher next to an answer's downloads. */
export function DesignSelect({ kind }: { kind: 'slides' | 'documents' }) {
  const { choice, choose } = useDesigns();
  const t = useT();
  const themes = kind === 'slides' ? SLIDE_THEMES : DOC_THEMES;
  return (
    <label className="relative inline-flex items-center gap-1 rounded-md px-2 py-1 hover:text-ink">
      <span>{t('التصميم:', 'Design:')}</span>
      <select
        value={kind === 'slides' ? choice.slides : choice.documents}
        onChange={event => choose(kind, event.target.value)}
        className="cursor-pointer bg-transparent text-ink focus:outline-none"
      >
        {themes.map(th => <option key={th.id} value={th.id} className="bg-abyss">{t(th.name, th.name_en)}</option>)}
      </select>
    </label>
  );
}

/** A deck answer, slide by slide, in the chosen design. */
export function DeckView({ slides }: { slides: Slide[] }) {
  const { choice } = useDesigns();
  const t = useT();
  const theme = slideTheme(choice.slides);
  return (
    <ol className="grid gap-4">
      {slides.map((slide, i) => (
        <li key={i} className="overflow-hidden rounded-[12px] shadow-raised-sm" title={slide.notes ? t(`ملاحظات المتحدث: ${slide.notes}`, `Speaker notes: ${slide.notes}`) : undefined}>
          <SlideView theme={theme} slides={slides} index={i} />
        </li>
      ))}
    </ol>
  );
}

/** A document answer on its page, in the chosen design. */
export function DocumentView({ content }: { content: string }) {
  const { choice } = useDesigns();
  return <DocPage theme={docTheme(choice.documents)} blocks={parseBlocks(content)} />;
}
