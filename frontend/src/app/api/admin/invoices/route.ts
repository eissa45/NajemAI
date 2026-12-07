import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { INVOICE_STATUSES, type AdminInvoice, type AdminPage } from '@/types/admin';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;

  const params = req.nextUrl.searchParams;
  const query = new URLSearchParams();
  const status = params.get('status');
  if (status && (INVOICE_STATUSES as readonly string[]).includes(status)) query.set('status', status);
  const q = params.get('q')?.trim().slice(0, 64);
  if (q) query.set('q', q);
  query.set('page', String(Math.max(1, Math.floor(Number(params.get('page')) || 1))));

  const result = await backendRequest<AdminPage<AdminInvoice>>(`admin/invoices?${query}`);
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
