import type { Locale } from '@/lib/i18n';

// A scanned memory file is read this many pages deep; each page takes a few seconds.
export const MEMORY_OCR_PAGES = 30;

export type ScannedPdf = { text: string; pages: number; total: number };

/**
 * The text of a scanned PDF memory file, read by OCR in this browser before the upload.
 * Null when the PDF already carries text (the server reads that), or when nothing could be
 * recognised: the file is then uploaded as it is.
 */
export async function scannedPdfText(file: File, onProgress: (label: string) => void, locale: Locale): Promise<ScannedPdf | null> {
  try {
    // Loaded on first use: the PDF and OCR engines are large.
    const { pdfMemoryText } = await import('@/lib/pdfText');
    if (await pdfMemoryText(file)) return null;
    const { ocrPdf } = await import('@/lib/invoices/ocr');
    const read = await ocrPdf(file, p => onProgress(`${p.label} ${p.percent}%`), locale, MEMORY_OCR_PAGES);
    return read.text.trim().length < 20 ? null : read;
  } catch {
    return null;
  }
}

/** What to tell the user about a PDF that was read by OCR. */
export function scannedNote(name: string, scan: ScannedPdf, locale: Locale): string {
  const part = scan.total > scan.pages
    ? locale === 'en' ? `the first ${scan.pages} of its ${scan.total} pages were` : `قُرئت أول ${scan.pages} صفحة من ${scan.total}`
    : locale === 'en' ? 'it was' : 'قُرئ';
  return locale === 'en'
    ? `“${name}” added; ${part} read by OCR, so check important figures against the original.`
    : `أُضيف «${name}»؛ ${part} بالتعرّف الضوئي، فطابق الأرقام المهمة مع الأصل.`;
}
