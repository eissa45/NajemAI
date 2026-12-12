import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const amount = z.number().min(0).max(100_000_000).nullable().optional();
const input = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  total: amount,
  vat: amount,
  orders: z.number().int().min(0).max(1_000_000).nullable().optional(),
  cash: amount,
  card: amount,
  note: z.string().max(300).nullable().optional(),
  branch_id: z.number().int().min(0).nullable().optional(),
}).strict();

/** The account's latest daily closings («إقفال اليوم»). */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/closings?user_id=${(await currentUser())!.id}`));
}

/** Saves (or replaces) one day's closing figures. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تحقق من الأرقام والتاريخ.' }, { status: 422 });
  return forward(await backendRequest('account/closings', { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
