import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import { isReference } from '@/lib/invoices/wire';

export const runtime = 'nodejs';

type Context = { params: Promise<{ reference: string }> };

/** Sends a posted invoice to the account's Zoho Books now, as a journal. */
export async function POST(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { reference } = await params;
  if (!isReference(reference)) return Response.json({ error: 'لم نجد هذه الفاتورة في فواتيرك المرسلة.' }, { status: 404 });
  return forward(await backendRequest(`invoices/${reference}/zoho`, { method: 'POST', body: { user_id: (await currentUser())!.id }, timeoutMs: 30_000 }));
}
