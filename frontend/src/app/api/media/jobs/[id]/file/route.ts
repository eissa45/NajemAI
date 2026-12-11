import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRaw } from '@/lib/api/client';
import { isJobId } from '@/types/media';

export const runtime = 'nodejs';

const MISSING = 'الملف غير موجود.';

/** The finished image or video from Najem's own storage: inline for the preview, ?download=1 to save it. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isJobId(id)) return Response.json({ error: MISSING }, { status: 404 });

  const response = await backendRaw(`media/jobs/${id}/file?user_id=${(await currentUser())!.id}`, { timeoutMs: 120000 });
  if (!response || !response.ok || !response.body) {
    return Response.json({ error: MISSING }, { status: response?.status === 404 ? 404 : 503 });
  }
  const type = response.headers.get('content-type') ?? '';
  const safeType = type.startsWith('image/png') ? 'image/png' : type.startsWith('video/mp4') ? 'video/mp4' : 'application/octet-stream';
  const name = `najem-${safeType === 'video/mp4' ? 'video' : 'image'}-${id.slice(0, 8)}.${safeType === 'video/mp4' ? 'mp4' : 'png'}`;
  const headers: Record<string, string> = {
    'Content-Type': safeType,
    'Content-Disposition': `${req.nextUrl.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${name}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  };
  const length = response.headers.get('content-length');
  if (length) headers['Content-Length'] = length;
  return new Response(response.body, { headers });
}
