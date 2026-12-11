import { NextRequest } from 'next/server';
import { z } from 'zod';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import { postResultFromWire } from '@/lib/invoices/invoiceMath';
import { headerForServer, INVALID_INVOICE, invoiceHeader, invoiceLine, isReference } from '@/lib/invoices/wire';
import type { PostLedgerResultWire } from '@/types/automation';

export const runtime = 'nodejs';

type Context = { params: Promise<{ reference: string }> };

const resend = z.object({ invoice: invoiceHeader, lines: z.array(invoiceLine).min(1).max(200) }).strict();

const unknown = () => Response.json({ error: 'لم نجد هذه الفاتورة في فواتيرك المرسلة.' }, { status: 404 });

/** Sends an edited invoice again under the same reference. */
export async function PUT(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { reference } = await params;
  if (!isReference(reference)) return unknown();
  let body: z.infer<typeof resend>;
  try {
    body = resend.parse(await req.json());
  } catch {
    return Response.json({ error: INVALID_INVOICE }, { status: 422 });
  }
  const result = await backendRequest<PostLedgerResultWire>(`invoices/${reference}`, {
    method: 'PUT',
    body: { lines: body.lines, invoice: headerForServer(body.invoice), user_id: (await currentUser())!.id },
    timeoutMs: 30_000,
  });
  if (result.ok) return Response.json(postResultFromWire(result.data));
  return forward(result);
}

/** Deletes a sent invoice from the account's list. */
export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { reference } = await params;
  if (!isReference(reference)) return unknown();
  return forward(await backendRequest(`invoices/${reference}`, { method: 'DELETE', body: { user_id: (await currentUser())!.id } }));
}
