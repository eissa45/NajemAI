import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** The signed-in account's own saved workflows. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const user = (await currentUser())!;
  const page = wholeId(req.nextUrl.searchParams.get('page')) ?? 1;
  return forward(await backendRequest(`workflows?user_id=${user.id}&admin=${user.role === 'admin' ? 1 : 0}&page=${page}`));
}
