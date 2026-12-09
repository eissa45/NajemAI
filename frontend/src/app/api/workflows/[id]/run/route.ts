import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({
  text: z.string().trim().max(20000).optional(),
  amount_aed: z.number().min(0).max(100_000_000).optional(),
}).strict();

type Context = { params: Promise<{ id: string }> };

/** Runs one of the account's saved workflows now. The model answer can take a while. */
export async function POST(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!id || !body.success) return Response.json({ error: 'تحقق من النص والمبلغ.' }, { status: 422 });
  const user = (await currentUser())!;
  return forward(await backendRequest(`workflows/${id}/run`, {
    method: 'POST',
    body: { ...body.data, user_id: user.id, admin: user.role === 'admin' },
    timeoutMs: 200_000,
  }));
}
