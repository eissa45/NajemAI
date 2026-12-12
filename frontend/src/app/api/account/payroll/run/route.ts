import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const input = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  reference: z.string().max(35).optional(),
  lines: z.array(z.object({
    employee_id: z.number().int().positive(),
    variable: z.number().min(0).max(10_000_000).optional(),
    unpaid_days: z.number().int().min(0).max(31).optional(),
  }).strict()).max(500),
}).strict();

/** A month's payroll and its WPS salary file (SIF), returned to the owner only, never stored. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تعذّر إعداد كشف الرواتب.' }, { status: 422 });
  const result = await backendRequest('account/payroll/run', { method: 'POST', body: { ...body.data, user_id: (await currentUser())!.id }, timeoutMs: 30_000 });
  const response = forward(result);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
