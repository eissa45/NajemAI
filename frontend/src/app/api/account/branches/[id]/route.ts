import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

const input = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  cashier_ids: z.array(z.number().int().positive()).max(50).optional(),
}).strict();

function branchId(raw: string): number | null {
  return /^\d{1,12}$/.test(raw) ? Number(raw) : null;
}

/** Renames a branch or sets its cashiers. */
export async function PUT(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = branchId((await params).id);
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (id === null || !body.success) return Response.json({ error: 'تعذّر حفظ الفرع.' }, { status: 422 });
  return forward(await backendRequest(`account/branches/${id}`, { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}

/** Archives a branch; its past closings are kept. */
export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = branchId((await params).id);
  if (id === null) return Response.json({ error: 'فرع غير صحيح.' }, { status: 422 });
  return forward(await backendRequest(`account/branches/${id}?user_id=${(await currentUser())!.id}`, { method: 'DELETE' }));
}
