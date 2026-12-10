/** The same small Markdown subset the chat shows, as plain data for the Word and PDF files. */

export type Run = { text: string; bold: boolean };

export type Block =
  | { kind: 'title' | 'heading' | 'subheading' | 'paragraph'; runs: Run[] }
  | { kind: 'bullets' | 'numbers'; items: Run[][] }
  | { kind: 'table'; header: Run[][]; rows: Run[][][] };

/**
 * Markdown marks a reader should never see: links keep their words, __bold__ becomes **bold**,
 * and italic or strike-through marks go. **bold** and `code` are left for the renderer.
 */
export function cleanInline(text: string): string {
  return text
    .replace(/!?\[([^\]]+)\]\((?:[^()\s]+)\)/g, '$1')
    .replace(/__([^_]+)__/g, '**$1**')
    .replace(/(^|[^*])\*(?![\s*])([^*\n]+?)\*(?!\*)/g, '$1$2')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,،:;!?])/g, '$1$2')
    .replace(/~~([^~]+)~~/g, '$1');
}

/** One Markdown line, read for its role: heading, list item, rule, quote or table row. */
export const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/;
export const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
export const QUOTE = /^>\s?/;
export const isTableLine = (line: string) => /^\|.*\|$/.test(line.trim()) && line.trim().length > 2;

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
const isDivider = (row: string[]) => row.length > 0 && row.every(c => /^:?-{1,}:?$/.test(c));

/** A run of "| a | b |" lines as a header and rows, every row padded to the same width. */
export function parseTable(lines: string[]): { header: string[]; rows: string[][] } {
  const all = lines.map(cells);
  const divider = all.findIndex(isDivider);
  const body = all.filter((_, i) => i !== divider);
  const header = divider === 1 ? body[0] : [];
  const rows = divider === 1 ? body.slice(1) : body;
  const width = Math.max(header.length, ...rows.map(r => r.length));
  const pad = (row: string[]) => [...row, ...Array(Math.max(0, width - row.length)).fill('')];
  return { header: header.length ? pad(header) : [], rows: rows.map(pad) };
}

/** Splits **bold** from plain text and drops inline code marks and [n] citations. */
export function runs(text: string): Run[] {
  return cleanInline(text)
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s*\[\d{1,2}\]/g, '')
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map(part => (part.startsWith('**') && part.endsWith('**') && part.length > 4 ? { text: part.slice(2, -2), bold: true } : { text: part, bold: false }));
}

export const plain = (text: string) => runs(text).map(r => r.text).join('');

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { kind: 'bullets' | 'numbers'; items: Run[][] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', runs: runs(paragraph.join(' ')) });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };

  let table: string[] = [];
  const flushTable = () => {
    if (table.length) {
      const { header, rows } = parseTable(table);
      if (rows.length || header.length) blocks.push({ kind: 'table', header: header.map(runs), rows: rows.map(r => r.map(runs)) });
    }
    table = [];
  };

  for (const raw of text.split('\n')) {
    if (isTableLine(raw)) {
      flushParagraph();
      flushList();
      table.push(raw);
      continue;
    }
    flushTable();
    const line = raw.trim().replace(QUOTE, '').trim();
    const heading = line.match(HEADING);
    const bullet = line.match(/^[-*•+]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (!line || RULE.test(line)) {
      flushParagraph();
      flushList();
    } else if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      const kind = level === 1 && !blocks.some(b => b.kind === 'title') ? 'title' : level <= 2 ? 'heading' : 'subheading';
      blocks.push({ kind, runs: runs(heading[2]) });
    } else if (bullet || numbered) {
      flushParagraph();
      const kind = numbered ? 'numbers' : 'bullets';
      if (list && list.kind !== kind) flushList();
      list ??= { kind, items: [] };
      list.items.push(runs((bullet ?? numbered)![1]));
    } else {
      flushList();
      // A line that is wholly bold, or a "label: value" line, stands on its own.
      if (/^\*\*[^*]+\*\*/.test(line)) {
        flushParagraph();
        blocks.push({ kind: 'paragraph', runs: runs(line) });
      } else {
        paragraph.push(line);
      }
    }
  }
  flushTable();
  flushParagraph();
  flushList();
  return blocks;
}

/** The document's name: its title, or its first line. */
export function documentTitle(blocks: Block[], fallback: string): string {
  const first = blocks.find(b => b.kind === 'title') ?? blocks.find(b => b.kind === 'heading');
  const text = first && 'runs' in first ? first.runs.map(r => r.text).join('') : '';
  return text.trim() || fallback;
}

/** A file name safe on Windows and macOS, keeping Arabic. */
export function fileName(title: string, extension: string): string {
  const base = title.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'najem';
  return `${base}.${extension}`;
}
