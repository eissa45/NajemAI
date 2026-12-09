import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

/** The last runs of one of the account's saved workflows. */
export async function GET(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: 'سير العمل غير موجود.' }, { status: 404 });
  const user = (await currentUser())!;
  return forward(await backendRequest(`workflows/${id}/runs?user_id=${user.id}&admin=${user.role === 'admin' ? 1 : 0}`));
}
