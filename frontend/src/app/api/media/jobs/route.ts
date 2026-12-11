import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRaw, backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import { firstError } from '@/types/settings';
import { MEDIA_INPUT_MAX_BYTES, MEDIA_INPUT_TYPES } from '@/types/media';

export const runtime = 'nodejs';

const UNREACHABLE = 'تعذر الوصول إلى خادم نجم حالياً. يرجى المحاولة لاحقاً.';
const FIELDS = ['kind', 'prompt', 'aspect', 'quality', 'duration', 'mode', 'idempotency_key', 'source_job'] as const;

/** The signed-in account's image or video requests, newest first. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const kind = req.nextUrl.searchParams.get('kind');
  const filter = kind === 'image' || kind === 'video' ? `&kind=${kind}` : '';
  return forward(await backendRequest(`media/jobs?user_id=${(await currentUser())!.id}${filter}`));
}

/** A new request. Generation itself runs on Najem's own GPU server, never at an outside provider. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;

  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: 'الطلب غير مكتمل.' }, { status: 422 });
  const body = new FormData();
  body.set('user_id', String((await currentUser())!.id));
  for (const field of FIELDS) {
    const value = form.get(field);
    if (typeof value === 'string' && value !== '') body.set(field, value.slice(0, 2100));
  }
  const image = form.get('image');
  if (image instanceof File && image.size > 0) {
    if (!MEDIA_INPUT_TYPES.includes(image.type)) return Response.json({ error: 'الصور المقبولة: PNG وJPEG وWebP.' }, { status: 415 });
    if (image.size > MEDIA_INPUT_MAX_BYTES) return Response.json({ error: 'الحد الأقصى للصورة 10 ميغابايت.' }, { status: 413 });
    body.set('image', image, image.name || 'image');
  }

  const response = await backendRaw('media/jobs', { method: 'POST', body, timeoutMs: 30000 });
  if (!response) return Response.json({ error: UNREACHABLE }, { status: 503 });
  const data = await response.json().catch(() => null);
  if (response.ok) return Response.json(data, { status: response.status });
  const message = firstError(data?.errors) ?? (response.status < 500 || response.status === 503 ? (typeof data?.message === 'string' ? data.message : UNREACHABLE) : UNREACHABLE);
  return Response.json({ error: message, reason: data?.reason }, { status: response.status });
}
