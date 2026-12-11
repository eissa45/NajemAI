import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';
import { isReference } from '@/lib/invoices/wire';

export const runtime = 'nodejs';

type Context = { params: Promise<{ reference: string }> };

/** Takes a sent invoice back to edit it: it leaves the books and the approval queue until sent again. */
export async function POST(req: NextRequest, { params }: Context) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { reference } = await params;
  if (!isReference(reference)) return Response.json({ error: 'لم نجد هذه الفاتورة في فواتيرك المرسلة.' }, { status: 404 });
  return forward(await backendRequest(`invoices/${reference}/withdraw`, { method: 'POST', body: { user_id: (await currentUser())!.id } }));
}
