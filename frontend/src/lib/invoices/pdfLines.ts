export type PdfTextItem = { str: string; x: number; y: number; width: number; fontSize: number };

/**
 * One text line per row of the page, cells separated by spaces. Plain text
 * extraction glues table cells together ("10" + "3,000.00"), so rows are rebuilt
 * from positions: same baseline → same row, ordered left to right.
 */
export function pageLines(items: PdfTextItem[]): string {
  const rows: { y: number; size: number; items: PdfTextItem[] }[] = [];
  for (const item of items.filter(i => i.str.trim())) {
    const row = rows.find(r => Math.abs(r.y - item.y) <= Math.max(2, Math.min(r.size, item.fontSize) * 0.5));
    if (row) row.items.push(item);
    else rows.push({ y: item.y, size: item.fontSize || 10, items: [item] });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map(row => {
      const cells = row.items.sort((a, b) => a.x - b.x);
      let line = '';
      cells.forEach((cell, i) => {
        const previous = cells[i - 1];
        const gap = previous ? cell.x - (previous.x + previous.width) : 0;
        line += (previous && gap > (cell.fontSize || 10) * 0.15 ? ' ' : '') + cell.str;
      });
      return line.replace(/\s+/g, ' ').trim();
    })
    .join('\n');
}
