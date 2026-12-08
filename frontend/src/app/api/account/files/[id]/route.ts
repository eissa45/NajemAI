import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRaw, backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

const MISSING = 'الملف غير موجود.';

/** Download one of the team's memory files. */
export async function GET(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: MISSING }, { status: 404 });

  const response = await backendRaw(`account/files/${id}?user_id=${(await currentUser())!.id}`);
  if (!response || !response.ok || !response.body) {
    return Response.json({ error: MISSING }, { status: response?.status === 404 ? 404 : 503 });
  }
  return new Response(response.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': response.headers.get('content-disposition') ?? 'attachment',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: MISSING }, { status: 404 });
  return forward(await backendRequest(`account/files/${id}?user_id=${(await currentUser())!.id}`, { method: 'DELETE' }));
}
