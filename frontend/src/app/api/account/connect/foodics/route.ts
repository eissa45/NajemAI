import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** The account's Foodics link: the business name and how far sales are read, never its token. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/connect/foodics?user_id=${(await currentUser())!.id}`));
}

/** Disconnects Foodics and forgets the sales Najem read from it. */
export async function DELETE(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/connect/foodics?user_id=${(await currentUser())!.id}`, { method: 'DELETE', timeoutMs: 20_000 }));
}
