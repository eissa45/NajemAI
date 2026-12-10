/**
 * Optical character recognition for scanned invoices, in the browser.
 *
 * The image never leaves the user's device: tesseract.js runs in a Web Worker
 * with the Arabic and English models served from /ocr (see
 * scripts/copy-ocr-assets.cjs), and scanned PDF pages are rendered to images
 * locally first. Everything is loaded on first use only.
 */
import type { Worker } from 'tesseract.js';
import { tr, type Locale } from '../i18n';
import { ocrLines } from './ocrLines';

export type OcrProgress = { label: string; percent: number };
type Listener = (progress: OcrProgress) => void;

const MAX_PDF_PAGES = 5;

/** Tesseract's progress stages → [Arabic, English] labels shown to the user. */
const STAGES: Record<string, [string, string]> = {
  'loading tesseract core': ['تحميل محرك التعرّف الضوئي', 'Loading the OCR engine'],
  'initializing tesseract': ['تهيئة المحرك', 'Starting the engine'],
  'loading language traineddata': ['تحميل نموذج العربية والإنجليزية', 'Loading the Arabic and English models'],
  'loading language traineddata (from cache)': ['تحميل نموذج اللغة', 'Loading the language model'],
  'initializing api': ['تهيئة المحرك', 'Starting the engine'],
  'recognizing text': ['قراءة النص', 'Reading the text'],
};

let listener: Listener | null = null;
let language: Locale = 'ar';
let worker: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  worker ??= (async () => {
    const { createWorker, OEM, PSM } = await import('tesseract.js');
    const at = (path: string) => new URL(path, window.location.origin).href;
    const w = await createWorker(['ara', 'eng'], OEM.LSTM_ONLY, {
      workerPath: at('/ocr/worker.min.js'),
      corePath: at('/ocr/core'),
      langPath: at('/ocr/lang'),
      gzip: true,
      workerBlobURL: false,
      logger: m => {
        if (listener && typeof m.progress === 'number') {
          const [ar, en] = STAGES[m.status] ?? STAGES['recognizing text'];
          listener({ label: tr(language, ar, en), percent: Math.round(m.progress * 100) });
        }
      },
    });
    // Keep the gaps between table columns, so "10   3,000.00" stays two numbers.
    await w.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1' });
    return w;
  })();
  worker.catch(() => {
    worker = null;
  });
  return worker;
}

/** Text of an invoice photo or scan (PNG, JPEG, WebP, or a canvas). */
export async function ocrImage(image: Blob | HTMLCanvasElement, onProgress?: Listener, locale: Locale = 'ar'): Promise<string> {
  listener = onProgress ?? null;
  language = locale;
  try {
    const w = await getWorker();
    const { data } = await w.recognize(image, {}, { blocks: true, text: true });
    const words = (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));
    return words.length ? ocrLines(words) : data.text;
  } finally {
    listener = null;
  }
}

/** Text of a scanned PDF: each page (up to 5, or maxPages) is drawn at 2× and read. `total` is the file's page count. */
export async function ocrPdf(
  file: Blob,
  onProgress?: Listener,
  locale: Locale = 'ar',
  maxPages = MAX_PDF_PAGES,
): Promise<{ text: string; pages: number; total: number }> {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  const pages = Math.min(pdf.numPages, maxPages);
  const texts: string[] = [];
  for (let n = 1; n <= pages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    texts.push(
      await ocrImage(
        canvas,
        p => onProgress?.({ label: pages > 1 ? `${p.label} — ${tr(locale, `صفحة ${n} من ${pages}`, `page ${n} of ${pages}`)}` : p.label, percent: p.percent }),
        locale,
      ),
    );
  }
  return { text: texts.join('\n'), pages, total: pdf.numPages };
}
