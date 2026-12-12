import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import { employeeInput } from './input';

export const runtime = 'nodejs';

/** Adds an employee; the person number and account are stored encrypted on the server. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = employeeInput.required({ name: true, person_id: true, routing_code: true, account: true, basic: true })
    .safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'أكمل بيانات الموظف.' }, { status: 422 });
  return forward(await backendRequest('account/payroll/employees', { method: 'POST', body: { ...body.data, user_id: (await currentUser())!.id } }));
}
