import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import type { ChannelTestReport } from '@/types/account';

export const runtime = 'nodejs';

/** Sends a test message on each saved contact channel of the signed-in account. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest<ChannelTestReport>('account/channels/test', {
    method: 'POST',
    body: { user_id: (await currentUser())!.id },
    timeoutMs: 30_000,
  }));
}
