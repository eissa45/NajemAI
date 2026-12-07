import { Fragment, type ReactNode } from 'react';

/** Bold, inline code and [n] citations. Text only: nothing is parsed as HTML. */
function inline(text: string, key: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\])/g).map((part, i) => {
    const k = `${key}-${i}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={k} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={k} className="rounded bg-white/[0.06] px-1 text-[0.92em]" dir="auto">{part.slice(1, -1)}</code>;
    if (/^\[\d{1,2}\]$/.test(part)) return <sup key={k} className="mx-0.5 rounded bg-najem-cyan/15 px-1 text-[0.7rem] text-najem-cyan">{part.slice(1, -1)}</sup>;
    return <Fragment key={k}>{part}</Fragment>;
  });
}

/** A small, safe subset of Markdown for model answers: headings, lists, paragraphs. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      const k = `p${blocks.length}`;
      blocks.push(<p key={k} className="leading-8">{inline(paragraph.join(' '), k)}</p>);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      const k = `l${blocks.length}`;
      const items = list.items.map((item, i) => <li key={i}>{inline(item, `${k}-${i}`)}</li>);
      blocks.push(list.ordered
        ? <ol key={k} className="list-decimal space-y-1 ps-6 leading-7">{items}</ol>
        : <ul key={k} className="list-disc space-y-1 ps-6 leading-7 marker:text-mist">{items}</ul>);
      list = null;
    }
  };

  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (!line.trim()) {
      flushParagraph();
      flushList();
    } else if (heading) {
      flushParagraph();
      flushList();
      const k = `h${blocks.length}`;
      const level = heading[1].length;
      blocks.push(level <= 2
        ? <h3 key={k} className="mt-2 text-base font-semibold text-ink">{inline(heading[2], k)}</h3>
        : <h4 key={k} className="mt-1 text-sm font-semibold text-ink">{inline(heading[2], k)}</h4>);
    } else if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
    } else {
      flushList();
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  flushList();

  return <div className="flex flex-col gap-3 text-[0.95rem] text-ink/90" dir="auto">{blocks}</div>;
}
