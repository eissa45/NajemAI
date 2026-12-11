import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** Posts a signed test event to the saved address. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest('account/connect/webhook/test', { method: 'POST', body: { user_id: (await currentUser())!.id }, timeoutMs: 20_000 }));
}
