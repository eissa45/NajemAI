import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ enabled: z.boolean() }).strict();

/** Turns the morning reminder for a missing daily closing on or off. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تعذّر حفظ الإعداد.' }, { status: 422 });
  return forward(await backendRequest('account/closings/reminder', { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
