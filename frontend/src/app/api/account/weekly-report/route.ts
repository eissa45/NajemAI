import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ enabled: z.boolean() }).strict();

/** Whether the account receives the weekly email report, and the address it goes to. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/connect/weekly-report?user_id=${(await currentUser())!.id}`));
}

/** Turns the weekly email report on or off. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تعذّر حفظ الإعداد.' }, { status: 422 });
  return forward(await backendRequest('account/connect/weekly-report', { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
