import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ name: z.string().trim().min(1).max(80), access: z.enum(['read', 'run', 'approve']).optional() }).strict();

/** Creates a key; the answer is the only time the key itself is shown. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'اكتب اسماً للمفتاح، مثل «تطبيق Claude».' }, { status: 422 });
  const result = await backendRequest('account/connect/keys', { method: 'POST', body: { ...body.data, user_id: (await currentUser())!.id } });
  const response = forward(result);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
