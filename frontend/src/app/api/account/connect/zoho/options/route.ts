import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** The organisations in the linked Zoho Books and the chosen one's active accounts, read live. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/connect/zoho/options?user_id=${(await currentUser())!.id}`, { timeoutMs: 30_000 }));
}
