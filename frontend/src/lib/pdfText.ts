import { extractTextItems, getDocumentProxy } from 'unpdf';
import { pageLines } from '@/lib/invoices/pdfLines';

// Laravel keeps at most this much text for one PDF (MemoryFile::MAX_TEXT_CHARS).
const MAX_CHARS = 1_500_000;

/**
 * The text of a PDF memory file, read here because Laravel has no PDF parser. Null when the
 * file has no readable text: scanned, password-protected or damaged. The upload still goes
 * ahead; the file is kept but memory search cannot read it.
 */
export async function pdfMemoryText(file: File): Promise<string | null> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return null;
    const { items } = await extractTextItems(await getDocumentProxy(bytes));
    const text = items.map(pageLines).join('\n').trim();
    return text.length < 20 ? null : text.slice(0, MAX_CHARS);
  } catch {
    return null;
  }
}
