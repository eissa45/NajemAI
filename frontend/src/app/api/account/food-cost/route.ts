import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Food cost for a period: purchases as a share of sales, per branch. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const from = req.nextUrl.searchParams.get('from') ?? '';
  const to = req.nextUrl.searchParams.get('to') ?? '';
  if (!DATE.test(from) || !DATE.test(to)) return Response.json({ error: 'اختر الفترة.' }, { status: 422 });
  return forward(await backendRequest(`account/food-cost?user_id=${(await currentUser())!.id}&from=${from}&to=${to}`));
}
