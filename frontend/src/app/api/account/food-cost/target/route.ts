import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ target: z.number().gt(0).max(100).nullable() }).strict();

/** Sets the food cost target (a percentage), or removes it and its Monday alert with null. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'الهدف نسبة بين 1 و100.' }, { status: 422 });
  return forward(await backendRequest('account/food-cost/target', { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
