import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ supplier: z.string().trim().min(1).max(255), counted: z.boolean() }).strict();

/** Counts a supplier in the food cost, or leaves it out (rent, utilities). */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تعذّر حفظ الإعداد.' }, { status: 422 });
  return forward(await backendRequest('account/food-cost/supplier', { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
