/** The same small Markdown subset the chat shows, as plain data for the Word and PDF files. */

export type Run = { text: string; bold: boolean };

export type Block =
  | { kind: 'title' | 'heading' | 'subheading' | 'paragraph'; runs: Run[] }
  | { kind: 'bullets' | 'numbers'; items: Run[][] };

/** Splits **bold** from plain text and drops inline code marks and [n] citations. */
export function runs(text: string): Run[] {
  return text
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

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (!line || /^-{3,}$/.test(line)) {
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
