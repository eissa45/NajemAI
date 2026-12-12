import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ name: z.string().trim().min(1).max(80) }).strict();

/** The account's branches and their cashiers. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/branches?user_id=${(await currentUser())!.id}`));
}

/** Adds a branch (plan holder only; the backend checks). */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'اكتب اسم الفرع (80 حرفاً على الأكثر).' }, { status: 422 });
  return forward(await backendRequest('account/branches', { method: 'POST', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
