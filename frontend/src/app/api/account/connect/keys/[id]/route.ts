import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

/** Revokes a key at once: apps using it stop working. */
export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: 'مفتاح غير معروف.' }, { status: 404 });
  return forward(await backendRequest(`account/connect/keys/${id}?user_id=${(await currentUser())!.id}`, { method: 'DELETE' }));
}
