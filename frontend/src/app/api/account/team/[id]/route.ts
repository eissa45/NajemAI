import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** The plan holder removes a user from the plan. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: 'المستخدم غير موجود في فريقك.' }, { status: 404 });
  return forward(await backendRequest(`account/team/${id}?user_id=${(await currentUser())!.id}`, { method: 'DELETE' }));
}

/** The plan holder gives a user the payroll task, or takes it back. Payroll is otherwise the holder's alone. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: 'المستخدم غير موجود في فريقك.' }, { status: 404 });
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (typeof body.payroll !== 'boolean') return Response.json({ error: 'تعذّر حفظ مهمة الرواتب.' }, { status: 422 });
  return forward(await backendRequest(`account/team/${id}`, { method: 'PUT', body: { payroll: body.payroll, user_id: (await currentUser())!.id } }));
}
