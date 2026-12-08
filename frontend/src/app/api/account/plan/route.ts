import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** Asks for a plan (or withdraws the request with a null plan). An administrator turns it on. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return forward(await backendRequest('account/plan-request', {
    method: 'PUT',
    body: { user_id: (await currentUser())!.id, plan_id: wholeId(body.plan_id) },
  }));
}
