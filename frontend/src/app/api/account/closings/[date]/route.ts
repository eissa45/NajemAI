import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** Removes one day's closing. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ date: string }> }) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: 'تاريخ غير صحيح.' }, { status: 422 });
  return forward(await backendRequest(`account/closings/${date}?user_id=${(await currentUser())!.id}`, { method: 'DELETE' }));
}
