import { NextRequest } from 'next/server';
import { currentUser, passwordAuth, sameOrigin, signOut } from '@/lib/admin/session';

export const runtime = 'nodejs';

/** Who is signed in (for the app shell). */
export async function GET() {
  const user = await currentUser();
  return Response.json({ user });
}

/** Sign in with email and password, or create a new account. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  const body = await req.json().catch(() => null);
  const kind = body?.kind === 'register' ? 'register' : 'login';
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const email = text(body?.email, 190);
  const password = typeof body?.password === 'string' ? body.password.slice(0, 200) : '';
  const name = text(body?.name, 120);
  if (!email || !password || (kind === 'register' && !name)) {
    return Response.json({ error: kind === 'register' ? 'اكتب الاسم والبريد وكلمة المرور.' : 'اكتب البريد وكلمة المرور.' }, { status: 422 });
  }

  const result = await passwordAuth(req, kind, kind === 'register' ? { name, email, password } : { email, password });
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json({ user: result.user });
}

/** Sign out. */
export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  await signOut();
  return Response.json({ ok: true });
}
