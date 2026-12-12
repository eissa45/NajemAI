import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';
import { employeeInput } from '../input';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

const MISSING = 'الموظف غير موجود.';

/** Edits an employee; an empty ID or account field keeps the stored one. */
export async function PUT(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: MISSING }, { status: 404 });
  const body = employeeInput.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تعذّر حفظ بيانات الموظف.' }, { status: 422 });
  return forward(await backendRequest(`account/payroll/employees/${id}`, { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id } }));
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const id = wholeId((await params).id);
  if (!id) return Response.json({ error: MISSING }, { status: 404 });
  return forward(await backendRequest(`account/payroll/employees/${id}?user_id=${(await currentUser())!.id}`, { method: 'DELETE' }));
}
