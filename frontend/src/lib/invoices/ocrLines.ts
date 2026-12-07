/**
 * Rebuilds the rows of a scanned invoice from OCR word boxes.
 *
 * Tesseract's page layout reads a table column by column ("Qty" block, then
 * "Price" block...), which separates every number from its label. Words that
 * share a baseline are put back on one line instead. Arabic lines read right
 * to left, other lines left to right, so the text comes out in reading order.
 */
export type OcrWord = { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } };

const ARABIC = /[؀-ۿ]/g;
const LATIN = /[A-Za-z]/g;

export function ocrLines(words: OcrWord[]): string {
  const rows: { mid: number; height: number; words: OcrWord[] }[] = [];
  for (const word of words.filter(w => w.text.trim())) {
    const height = Math.max(1, word.bbox.y1 - word.bbox.y0);
    const mid = (word.bbox.y0 + word.bbox.y1) / 2;
    const row = rows.find(r => Math.abs(r.mid - mid) <= Math.min(r.height, height) * 0.6);
    if (row) {
      row.words.push(word);
      row.mid = (row.mid * (row.words.length - 1) + mid) / row.words.length;
    } else rows.push({ mid, height, words: [word] });
  }
  return rows
    .sort((a, b) => a.mid - b.mid)
    .map(row => {
      const text = row.words.map(w => w.text).join(' ');
      const rtl = (text.match(ARABIC)?.length ?? 0) > (text.match(LATIN)?.length ?? 0);
      return row.words
        .sort((a, b) => (rtl ? b.bbox.x1 - a.bbox.x1 : a.bbox.x0 - b.bbox.x0))
        .map(w => w.text.trim())
        .join(' ');
    })
    .join('\n');
}
