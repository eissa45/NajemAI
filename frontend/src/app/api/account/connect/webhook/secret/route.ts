import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** Replaces the signing secret; the new one is shown once. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const response = forward(await backendRequest('account/connect/webhook/secret', { method: 'POST', body: { user_id: (await currentUser())!.id } }));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
