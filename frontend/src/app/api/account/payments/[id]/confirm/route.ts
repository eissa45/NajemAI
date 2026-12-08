import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** Back from the payment page: the server reads this account's payment from Ziina and records the outcome. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: 'الدفعة غير موجودة.' }, { status: 404 });
  return forward(await backendRequest(`payments/${id}/confirm`, { method: 'POST', body: { user_id: (await currentUser())!.id }, timeoutMs: 30000 }));
}
