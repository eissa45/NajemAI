import { NextRequest } from 'next/server';
import { userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';

export const runtime = 'nodejs';

/** Which models have a key on the server. Names only, never keys. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const result = await backendRequest<{ available: { id: string; label: string }[] }>('chat/providers');
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
