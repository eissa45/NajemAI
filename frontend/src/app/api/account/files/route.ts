import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRaw, backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import { pdfMemoryText } from '@/lib/pdfText';
import { MEMORY_EXTENSIONS, MEMORY_MAX_BYTES, firstError } from '@/types/settings';

export const runtime = 'nodejs';

const UNREACHABLE = 'تعذر الوصول إلى خادم نجم حالياً. يرجى المحاولة لاحقاً.';

/** The memory files of the signed-in account's team, and how many its plan lets it keep. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/files?user_id=${(await currentUser())!.id}`));
}

/** Upload one memory file. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return Response.json({ error: 'اختر ملفاً.' }, { status: 422 });
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!MEMORY_EXTENSIONS.includes(extension)) {
    return Response.json({ error: 'الملفات المقبولة: PDF وWord وExcel وPowerPoint والنصوص وCSV.' }, { status: 415 });
  }
  if (file.size > MEMORY_MAX_BYTES) return Response.json({ error: 'الحد الأقصى للملف 20 ميغابايت.' }, { status: 413 });

  const body = new FormData();
  body.set('user_id', String((await currentUser())!.id));
  body.set('file', file, file.name);
  if (extension === 'pdf') {
    // A scanned PDF has no text of its own; the browser sends what its OCR read.
    const sent = form?.get('text');
    const text = (await pdfMemoryText(file)) ?? (typeof sent === 'string' && sent.trim().length >= 20 ? sent.slice(0, 1_500_000) : null);
    if (text) body.set('text', text);
  }
  const response = await backendRaw('account/files', { method: 'POST', body });
  if (!response) return Response.json({ error: UNREACHABLE }, { status: 503 });

  const data = await response.json().catch(() => null);
  if (response.ok) return Response.json(data, { status: response.status });
  const message = firstError(data?.errors) ?? (response.status < 500 && typeof data?.message === 'string' ? data.message : UNREACHABLE);
  return Response.json({ error: message, limit: data?.limit }, { status: response.status });
}
