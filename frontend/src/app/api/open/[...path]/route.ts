import type { NextRequest } from 'next/server';
import { clientKey, sameOrigin } from '@/lib/admin/session';
import { relay, safePath } from '@/lib/workspace/proxy';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ path: string[] }> };

/**
 * Public booking pages and shared links: no sign-in. The guest's address goes along so the server
 * can limit each guest on its own (every call reaches Laravel from this one server).
 */
async function handle(req: NextRequest, { params }: Ctx): Promise<Response> {
  if (req.method !== 'GET' && !sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  const { path } = await params;
  const joined = safePath(path);
  const allowed = joined && (
    path[0] === 'book'
    || (path[0] === 'docs' && path[1] === 'shared' && path.length === 3)
    || (path[0] === 'recordings' && path[1] === 'shared' && (path.length === 3 || (path.length === 4 && path[3] === 'file')))
  );
  if (!allowed) return Response.json({ error: 'غير موجود.' }, { status: 404 });
  return relay(req, joined, { clientIp: clientKey(req) });
}

export const GET = handle;
export const POST = handle;
