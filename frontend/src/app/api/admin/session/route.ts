import { NextRequest } from 'next/server';
import { sameOrigin, signIn, signOut } from '@/lib/admin/session';

export const runtime = 'nodejs';

/** Administrator sign-in. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  const body = await req.json().catch(() => null);
  const password = typeof body?.password === 'string' ? body.password.slice(0, 256) : '';
  if (!password) return Response.json({ error: 'اكتب كلمة المرور.' }, { status: 422 });

  const result = await signIn(req, password);
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json({ ok: true });
}

/** Sign out. */
export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  await signOut();
  return Response.json({ ok: true });
}
