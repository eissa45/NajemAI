import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ establishment_id: z.string().max(40), bank_routing_code: z.string().max(12) }).strict();

/** The establishment's MOHRE id and its bank's routing code, used in every salary file. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تعذّر حفظ بيانات المنشأة.' }, { status: 422 });
  return forward(await backendRequest('account/payroll/settings', { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
