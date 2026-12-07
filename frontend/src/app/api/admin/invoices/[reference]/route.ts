import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import type { AdminInvoice, AdminInvoiceDetail } from '@/types/admin';

export const runtime = 'nodejs';

const REFERENCE = /^NJM-\d{8}-\d{6}$/;

type Context = { params: Promise<{ reference: string }> };

export async function GET(req: NextRequest, { params }: Context) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const { reference } = await params;
  if (!REFERENCE.test(reference)) return Response.json({ error: 'مرجع غير صحيح.' }, { status: 404 });

  const result = await backendRequest<AdminInvoiceDetail>(`admin/invoices/${reference}`);
  if (!result.ok) return Response.json({ error: result.status === 404 ? 'الفاتورة غير موجودة.' : result.message }, { status: result.status });
  return Response.json(result.data);
}

/** Approve or reject an invoice that waits for approval. */
export async function POST(req: NextRequest, { params }: Context) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const { reference } = await params;
  if (!REFERENCE.test(reference)) return Response.json({ error: 'مرجع غير صحيح.' }, { status: 404 });

  const body = await req.json().catch(() => null);
  const action = body?.action;
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
  if (action !== 'approve' && action !== 'reject') return Response.json({ error: 'إجراء غير معروف.' }, { status: 422 });
  if (action === 'reject' && note.length < 3) return Response.json({ error: 'اكتب سبب الرفض.' }, { status: 422 });

  const result = await backendRequest<AdminInvoice>(`admin/invoices/${reference}/${action}`, {
    method: 'POST',
    body: note ? { note } : {},
  });
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
