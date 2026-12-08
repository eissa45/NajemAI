import { NextRequest } from 'next/server';
import { z } from 'zod';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({ price_aed: z.number().int().optional(), active: z.boolean().optional() }).strict();

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  const body = input.safeParse(await req.json().catch(() => null));
  if (!id || !body.success) return Response.json({ error: 'اكتب سعراً صحيحاً بالدرهم.' }, { status: 422 });
  return forward(await backendRequest(`admin/plans/${id}`, { method: 'PUT', body: body.data }));
}
