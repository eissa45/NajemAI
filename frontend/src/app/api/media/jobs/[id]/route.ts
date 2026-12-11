import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import { isJobId } from '@/types/media';

export const runtime = 'nodejs';

/** One request's current state; only its owner can read it. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isJobId(id)) return Response.json({ error: 'الطلب غير موجود.' }, { status: 404 });
  return forward(await backendRequest(`media/jobs/${id}?user_id=${(await currentUser())!.id}`));
}
