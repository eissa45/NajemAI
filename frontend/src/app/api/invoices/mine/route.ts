import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** «الفواتير المرسلة»: the signed-in account's own invoices, newest first. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`invoices/mine?user_id=${(await currentUser())!.id}`));
}
