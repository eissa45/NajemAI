import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { z } from 'zod';
import { backendRequest } from '@/lib/api/client';
import { calculateInvoice, postResultFromWire, totalsFromWire } from '@/lib/invoices/invoiceMath';
import { headerForServer, INVALID_INVOICE, invoiceHeader, invoiceLine as line } from '@/lib/invoices/wire';
import type { InvoiceTotalsWire, PostLedgerResultWire } from '@/types/automation';

export const runtime = 'nodejs';

const recalculate = z.object({
  action: z.literal('recalculate'),
  lines: z.array(line).min(1).max(200),
  threshold_aed: z.number().int().min(0).max(100_000_000).optional(),
}).strict();

const post = z.object({
  action: z.literal('post'),
  lines: z.array(line).min(1).max(200),
  invoice: invoiceHeader,
}).strict();

const input = z.discriminatedUnion('action', [recalculate, post]);

export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  let body: z.infer<typeof input>;
  try {
    body = input.parse(await req.json());
  } catch {
    return Response.json({ error: INVALID_INVOICE }, { status: 422 });
  }

  if (body.action === 'recalculate') {
    const result = await backendRequest<InvoiceTotalsWire>('invoices/audit-recalculate', {
      method: 'POST',
      body: { lines: body.lines, threshold_aed: body.threshold_aed },
    });
    if (result.ok) return Response.json({ ...totalsFromWire(result.data), source: 'server' });
    if (result.reachable) return Response.json({ error: result.message }, { status: result.status });
    return Response.json({ ...calculateInvoice(body.lines, body.threshold_aed), source: 'local' });
  }

  const result = await backendRequest<PostLedgerResultWire>('invoices/post-ledger', {
    method: 'POST',
    body: { lines: body.lines, invoice: headerForServer(body.invoice), user_id: (await currentUser())?.id },
    timeoutMs: 30_000,
  });
  if (result.ok) return Response.json(postResultFromWire(result.data), { status: 201 });

  const reference = (result.data as { reference?: unknown } | undefined)?.reference;
  return Response.json(
    { error: result.message, ...(typeof reference === 'string' ? { reference } : {}) },
    // 403: the plan's monthly invoice limit is used up; the message says so.
    { status: [403, 409, 422].includes(result.status) ? result.status : 503 },
  );
}
