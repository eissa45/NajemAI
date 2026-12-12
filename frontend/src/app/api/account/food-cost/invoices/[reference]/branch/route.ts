import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ branch_id: z.number().int().min(0) }).strict();

/** Sets the branch of a purchase invoice for the food cost. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { reference } = await params;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!/^NJM-\d{8}-\d{6}$/.test(reference) || !body.success) return Response.json({ error: 'تعذّر حفظ الفرع.' }, { status: 422 });
  return forward(await backendRequest(`account/food-cost/invoices/${reference}/branch`, { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
