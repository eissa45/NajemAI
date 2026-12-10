import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({
  name: z.string().trim().max(120).nullable().optional(),
  prompt: z.string().trim().min(3).max(4000).optional(),
  threshold_aed: z.number().int().min(0).max(100_000_000).optional(),
  trigger: z.enum(['message', 'upload', 'daily', 'weekly', 'monthly']).optional(),
  notify: z.enum(['whatsapp', 'email', 'both']).optional(),
  active: z.boolean().optional(),
}).strict();

type Context = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  const body = input.safeParse(await req.json().catch(() => null));
  if (!id || !body.success) return Response.json({ error: 'اكتب وصفاً واضحاً لسير العمل وحداً صحيحاً للاعتماد.' }, { status: 422 });
  const user = (await currentUser())!;
  return forward(await backendRequest(`workflows/${id}`, { method: 'PUT', body: { ...body.data, user_id: user.id, admin: user.role === 'admin' } }));
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: 'سير العمل غير موجود.' }, { status: 404 });
  const user = (await currentUser())!;
  return forward(await backendRequest(`workflows/${id}?user_id=${user.id}&admin=${user.role === 'admin' ? 1 : 0}`, { method: 'DELETE' }));
}
