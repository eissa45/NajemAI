import type { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { WORKSPACE_AREAS, relay, safePath } from '@/lib/workspace/proxy';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ path: string[] }> };

/** The workspace tools for the signed-in person: their id is added here, never taken from the browser. */
async function handle(req: NextRequest, { params }: Ctx): Promise<Response> {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { path } = await params;
  const joined = safePath(path);
  if (!joined || !WORKSPACE_AREAS.has(path[0])) return Response.json({ error: 'غير موجود.' }, { status: 404 });
  const user = (await currentUser())!;
  const long = path[0] === 'recordings' && (path[2] === 'chunks' || path[2] === 'file');
  return relay(req, joined, { userId: user.id, timeoutMs: long ? 180000 : 60000 });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
