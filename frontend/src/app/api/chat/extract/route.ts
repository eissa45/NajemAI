import { NextRequest } from 'next/server';
import { extractTextItems, getDocumentProxy } from 'unpdf';
import { adminGuard } from '@/lib/admin/session';
import { backendRaw } from '@/lib/api/client';
import { pageLines } from '@/lib/invoices/pdfLines';
import { firstError } from '@/types/settings';
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_BYTES } from '@/types/chat';

export const runtime = 'nodejs';

const MAX_CHARS = 120_000;
const UNREACHABLE = 'تعذر الوصول إلى خادم نجم حالياً. يرجى المحاولة لاحقاً.';

/**
 * Text of a file attached to a chat message. PDFs are read here; Word, Excel and PowerPoint
 * by Laravel. Nothing is stored: the text goes back to the browser for this conversation.
 */
export async function POST(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return Response.json({ error: 'اختر ملفاً.' }, { status: 422 });
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ATTACHMENT_EXTENSIONS.includes(extension)) {
    return Response.json({ error: 'الملفات المقبولة: PDF وWord وExcel وPowerPoint والنصوص.' }, { status: 415 });
  }
  if (file.size > ATTACHMENT_MAX_BYTES) return Response.json({ error: 'الحد الأقصى للملف 20 ميغابايت.' }, { status: 413 });

  if (extension === 'pdf') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
      return Response.json({ error: 'الملف ليس PDF صالحاً.' }, { status: 415 });
    }
    try {
      const pdf = await getDocumentProxy(bytes);
      const { items } = await extractTextItems(pdf);
      const text = items.map(pageLines).join('\n').trim();
      if (text.length < 20) {
        return Response.json({ error: 'هذا PDF ممسوح ضوئياً بلا نص مقروء. ارفع نسخة نصية منه.' }, { status: 422 });
      }
      return Response.json({ name: file.name, text: text.slice(0, MAX_CHARS), chars: text.length, truncated: text.length > MAX_CHARS });
    } catch {
      return Response.json({ error: 'تعذرت قراءة ملف PDF؛ قد يكون محمياً بكلمة مرور أو تالفاً.' }, { status: 422 });
    }
  }

  const body = new FormData();
  body.set('file', file, file.name);
  const response = await backendRaw('chat/extract', { method: 'POST', body });
  if (!response) return Response.json({ error: UNREACHABLE }, { status: 503 });
  const data = await response.json().catch(() => null);
  if (response.ok) return Response.json(data);
  const message = firstError(data?.errors) ?? (response.status < 500 && typeof data?.message === 'string' ? data.message : UNREACHABLE);
  return Response.json({ error: message }, { status: response.status });
}
