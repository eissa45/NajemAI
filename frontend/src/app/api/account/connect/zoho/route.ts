import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const zohoId = z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/);

const input = z.object({
  organization_id: zohoId,
  expense_account_id: zohoId.nullable().optional(),
  vat_account_id: zohoId.nullable().optional(),
  payable_account_id: zohoId.nullable().optional(),
  auto_push: z.boolean().optional(),
}).strict();

/** The account's Zoho Books link: the organisation and accounts chosen, never its tokens. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/connect/zoho?user_id=${(await currentUser())!.id}`));
}

/** Chooses the organisation, the three accounts and whether posted invoices go there automatically. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = input.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'تحقق من المنشأة والحسابات المختارة.' }, { status: 422 });
  return forward(await backendRequest('account/connect/zoho', { method: 'PUT', body: { ...body.data, user_id: (await currentUser())!.id }, timeoutMs: 30_000 }));
}

/** Disconnects Zoho Books and withdraws Najem's permission there. */
export async function DELETE(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/connect/zoho?user_id=${(await currentUser())!.id}`, { method: 'DELETE', timeoutMs: 20_000 }));
}
