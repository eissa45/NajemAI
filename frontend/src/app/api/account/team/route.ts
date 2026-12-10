import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** The users the signed-in account's plan covers, and the team it belongs to, if any. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/team?user_id=${(await currentUser())!.id}`));
}

/** Adds a user to the plan by email. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().slice(0, 190) : '';
  if (!email) return Response.json({ error: 'اكتب بريد المستخدم.' }, { status: 422 });
  return forward(await backendRequest('account/team', { method: 'POST', body: { user_id: (await currentUser())!.id, email } }));
}

/** The signed-in account accepts the invitation to the team it was added to. */
export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest('account/team/membership', { method: 'POST', body: { user_id: (await currentUser())!.id } }));
}

/** The signed-in account leaves the team it was added to, or turns the invitation down. */
export async function DELETE(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account/team/membership?user_id=${(await currentUser())!.id}`, { method: 'DELETE' }));
}
