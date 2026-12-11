import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ url: z.string().trim().max(500).nullable() }).strict();

/** Saves (or clears) the address run results are posted to. The first save also returns the signing secret. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تحقق من الرابط.' }, { status: 422 });
  const response = forward(await backendRequest('account/connect/webhook', { method: 'PUT', body: { url: body.data.url || null, user_id: (await currentUser())!.id } }));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
