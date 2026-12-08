import { NextRequest } from 'next/server';
import { currentUser, signOut, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

/** The signed-in account's contact channels, organisation memory link and plan. */
export async function GET(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  return forward(await backendRequest(`account?user_id=${(await currentUser())!.id}`));
}

export async function PUT(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return forward(await backendRequest('account', {
    method: 'PUT',
    body: {
      user_id: (await currentUser())!.id,
      phone: text(body.phone, 20)?.replace(/[\s-]/g, '') ?? null,
      telegram: text(body.telegram, 40),
      contact_email: text(body.contact_email, 190),
      memory_url: text(body.memory_url, 500),
    },
  }));
}

/** Deletes the account and its data, then ends the session. */
export async function DELETE(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const result = await backendRequest('account', {
    method: 'DELETE',
    body: { user_id: (await currentUser())!.id, confirm_email: text(body.confirm_email, 190) ?? '' },
  });
  if (result.ok) await signOut();
  return forward(result);
}
