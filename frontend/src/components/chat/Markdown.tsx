import { Fragment, type ReactNode } from 'react';
import { cleanInline, HEADING, isTableLine, parseTable, QUOTE, RULE } from '@/lib/chat/blocks';

/** Bold, inline code and [n] citations. Text only: nothing is parsed as HTML. */
function inline(text: string, key: string): ReactNode[] {
  return cleanInline(text).split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\])/g).map((part, i) => {
    const k = `${key}-${i}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={k} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={k} className="rounded bg-tint/[0.06] px-1 text-[0.92em]" dir="auto">{part.slice(1, -1)}</code>;
    if (/^\[\d{1,2}\]$/.test(part)) return <sup key={k} className="mx-0.5 rounded bg-accent/15 px-1 text-[0.7rem] text-accent">{part.slice(1, -1)}</sup>;
    return <Fragment key={k}>{part}</Fragment>;
  });
}

/**
 * A safe subset of Markdown for model answers: headings, lists, tables, quotes and paragraphs.
 * The reader sees formatted text, never the Markdown marks themselves.
 */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];
  let table: string[] = [];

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
  const flushTable = () => {
    if (!table.length) return;
    const k = `t${blocks.length}`;
    const { header, rows } = parseTable(table);
    table = [];
    blocks.push(
      <div key={k} className="relative overflow-x-auto rounded-xl border border-tint/[0.12]">
        <table className="w-full border-collapse text-[0.9rem]">
          {header.length > 0 && (
            <thead>
              <tr className="bg-tint/[0.06]">
                {header.map((cell, i) => <th key={i} scope="col" className="min-w-[8.5rem] px-3 py-2 text-start font-semibold text-ink">{inline(cell, `${k}-h${i}`)}</th>)}
              </tr>
            </thead>
          )}
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className="border-t border-tint/[0.1]">
                {row.map((cell, c) => <td key={c} className="min-w-[8.5rem] px-3 py-2 align-top leading-7">{inline(cell, `${k}-${r}-${c}`)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
  };

  for (const raw of text.split('\n')) {
    if (isTableLine(raw)) {
      flushParagraph();
      flushList();
      table.push(raw);
      continue;
    }
    flushTable();
    const quoted = QUOTE.test(raw.trim());
    const line = raw.trimEnd().replace(/^\s*>\s?/, '');
    const heading = line.trim().match(HEADING);
    const bullet = line.match(/^\s*[-*•+]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (!line.trim()) {
      flushParagraph();
      flushList();
    } else if (RULE.test(line.trim())) {
      flushParagraph();
      flushList();
      blocks.push(<hr key={`r${blocks.length}`} className="border-tint/[0.12]" />);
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
    } else if (quoted) {
      flushParagraph();
      flushList();
      const k = `q${blocks.length}`;
      blocks.push(<p key={k} className="border-s-2 border-accent/50 ps-3 leading-8 text-ink/80">{inline(line.trim(), k)}</p>);
    } else {
      flushList();
      paragraph.push(line.trim());
    }
  }
  flushTable();
  flushParagraph();
  flushList();

  return <div className="flex flex-col gap-3 text-[0.95rem] text-ink/90" dir="auto">{blocks}</div>;
}
