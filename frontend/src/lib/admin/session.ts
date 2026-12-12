import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { backendRequest } from '@/lib/api/client';
import {
  LoginLimiter,
  MIN_SECRET_LENGTH,
  SESSION_TTL_MS,
  createUserToken,
  readUserToken,
  type SessionUser,
} from '@/lib/admin/sessionToken';

/**
 * Accounts and sessions. The BFF keeps a signed, httpOnly session cookie; Laravel keeps the
 * accounts. Configured on the server only:
 *   NAJEM_SESSION_SECRET  at least 32 random characters (NAJEM_ADMIN_SECRET is read as a fallback)
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, NAJEM_PUBLIC_URL  for "Continue with Google"
 * Administrators are @najemai.ae accounts; everyone else is a user.
 */
export const SESSION_COOKIE = 'najem_session';

const limiter = new LoginLimiter();

function secret(): string {
  return (process.env.NAJEM_SESSION_SECRET || process.env.NAJEM_ADMIN_SECRET || '').trim();
}

/** Sign-in works only once the session secret is set. */
export const authConfigured = () => secret().length >= MIN_SECRET_LENGTH;
/** Kept for the admin pages. */
export const adminConfigured = authConfigured;

export const googleConfigured = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim() && process.env.NAJEM_PUBLIC_URL?.trim());

export async function currentUser(): Promise<SessionUser | null> {
  if (!authConfigured()) return null;
  const jar = await cookies();
  return readUserToken(jar.get(SESSION_COOKIE)?.value, secret());
}

export async function isAdmin(): Promise<boolean> {
  return (await currentUser())?.role === 'admin';
}

export function clientKey(req: NextRequest): string {
  // X-Real-IP is the peer nginx saw; the first X-Forwarded-For entry is whatever the client sent.
  return req.headers.get('x-real-ip')?.trim() || req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'local';
}

/** Rejects cross-site state changes: the Origin of a POST/PUT/DELETE must be this site. */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function startSession(user: SessionUser): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, createUserToken(user, secret()), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', // lax so the Google redirect back to us keeps the cookie
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export type AuthResult = { ok: true; user: SessionUser } | { ok: false; status: number; message: string };

/** Email and password sign-in, or a new account, through Laravel. */
export async function passwordAuth(
  req: NextRequest,
  kind: 'login' | 'register',
  fields: { email: string; password: string; name?: string },
): Promise<AuthResult> {
  if (!authConfigured()) return { ok: false, status: 503, message: 'تسجيل الدخول غير مفعّل على هذا الخادم.' };
  const client = clientKey(req);
  const wait = limiter.blockedFor(client);
  if (wait > 0) return { ok: false, status: 429, message: `محاولات كثيرة. حاول بعد ${Math.ceil(wait / 60000)} دقيقة.` };

  const result = await backendRequest<{ user: SessionUser }>(`auth/${kind}`, { method: 'POST', body: fields });
  if (!result.ok) {
    if (kind === 'login' && result.status === 401) limiter.fail(client);
    return { ok: false, status: result.status, message: result.message };
  }
  limiter.succeed(client);
  await startSession(result.data.user);
  return { ok: true, user: result.data.user };
}

/** Guard for API routes any signed-in account may call; writes must come from this site. */
export async function userGuard(req: NextRequest): Promise<Response | null> {
  if (!(await currentUser())) return Response.json({ error: 'سجّل الدخول للمتابعة.' }, { status: 401 });
  if (req.method !== 'GET' && !sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  return null;
}

/** Guard for the admin API routes: an @najemai.ae administrator session. */
export async function adminGuard(req: NextRequest): Promise<Response | null> {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'انتهت الجلسة. سجّل الدخول مرة أخرى.' }, { status: 401 });
  if (user.role !== 'admin') return Response.json({ error: 'هذه الصفحة لحسابات najemai.ae فقط.' }, { status: 403 });
  if (req.method !== 'GET' && !sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  return null;
}
