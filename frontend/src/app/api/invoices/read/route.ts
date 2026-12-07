import { NextRequest } from 'next/server';
import { userGuard } from '@/lib/admin/session';
import { extractTextItems, getDocumentProxy } from 'unpdf';
import { pageLines } from '@/lib/invoices/pdfLines';

export const runtime = 'nodejs';

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Text of an uploaded PDF invoice, for the intake agent to read. The file is
 * read in memory and not stored. Scanned PDFs have no text layer; the reply
 * says so, and the invoice is entered by hand.
 */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return Response.json({ error: 'أرفق ملف الفاتورة.' }, { status: 422 });
  if (file.size > MAX_BYTES) return Response.json({ error: 'الحد الأقصى لحجم الفاتورة 10 م.ب.' }, { status: 413 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
    return Response.json({ error: 'الملف ليس PDF صالحاً.' }, { status: 415 });
  }

  try {
    const pdf = await getDocumentProxy(bytes);
    const { totalPages, items } = await extractTextItems(pdf);
    const text = items.map(pageLines).join('\n');
    return Response.json({ pages: totalPages, text: text.slice(0, 200_000), scanned: text.trim().length < 20 });
  } catch {
    return Response.json({ error: 'تعذرت قراءة ملف PDF؛ قد يكون محمياً بكلمة مرور أو تالفاً.' }, { status: 422 });
  }
}
