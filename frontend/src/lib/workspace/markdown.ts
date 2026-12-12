/**
 * The document editor works in Markdown; the server stores the structured content and converts
 * Markdown back (RichText::fromMarkdown). This turns stored content into that Markdown, covering
 * the same blocks: headings, lists, task lists, tables, quotes, code and bold/italic text.
 */
type Node = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Node[] };

function inline(nodes: Node[] = []): string {
  return nodes.map((n) => {
    if (n.type === 'hardBreak') return ' ';
    let text = n.text ?? '';
    for (const mark of n.marks ?? []) {
      if (mark.type === 'bold') text = `**${text}**`;
      else if (mark.type === 'italic') text = `*${text}*`;
      else if (mark.type === 'code') text = `\`${text}\``;
      else if (mark.type === 'link' && typeof mark.attrs?.href === 'string') text = `[${text}](${mark.attrs.href})`;
    }
    return text;
  }).join('');
}

const firstText = (item: Node) => inline(item.content?.[0]?.content);

export function toMarkdown(doc: Node | null | undefined): string {
  const out: string[] = [];
  for (const block of doc?.content ?? []) {
    switch (block.type) {
      case 'heading': out.push(`${'#'.repeat(Math.min(3, Number(block.attrs?.level ?? 1)))} ${inline(block.content)}`); break;
      case 'bulletList': for (const item of block.content ?? []) out.push(`- ${firstText(item)}`); break;
      case 'orderedList': (block.content ?? []).forEach((item, i) => out.push(`${i + 1}. ${firstText(item)}`)); break;
      case 'taskList': for (const item of block.content ?? []) out.push(`- [${item.attrs?.checked ? 'x' : ' '}] ${firstText(item)}`); break;
      case 'blockquote': for (const p of block.content ?? []) out.push(`> ${inline(p.content)}`); break;
      case 'codeBlock': out.push(inline(block.content)); break;
      case 'horizontalRule': out.push('---'); break;
      case 'table':
        (block.content ?? []).forEach((row, i) => {
          out.push(`| ${(row.content ?? []).map(firstText).join(' | ')} |`);
          if (i === 0) out.push(`|${(row.content ?? []).map(() => '---').join('|')}|`);
        });
        break;
      default: out.push(inline(block.content));
    }
    out.push('');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
