import { NextRequest } from 'next/server';
import { z } from 'zod';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({
  plan_id: z.number().int().positive().nullable(),
  paid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
}).strict();

/** Records a payment: the account's plan and the day it is paid until. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  const body = input.safeParse(await req.json().catch(() => null));
  if (!id || !body.success) return Response.json({ error: 'اختر الباقة وتاريخ نهاية الاشتراك.' }, { status: 422 });
  return forward(await backendRequest(`admin/accounts/${id}/plan`, { method: 'PUT', body: body.data }));
}
