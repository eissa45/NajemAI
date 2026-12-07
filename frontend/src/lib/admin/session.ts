import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { LoginLimiter, MIN_SECRET_LENGTH, SESSION_TTL_MS, createSessionToken, sameText, verifySessionToken } from '@/lib/admin/sessionToken';

/**
 * Administrator sign-in. Configured on the server only:
 *   NAJEM_ADMIN_PASSWORD  the administrator's password
 *   NAJEM_ADMIN_SECRET    at least 32 random characters, used to sign the session cookie
 * When either is missing the admin area answers "not enabled" and no sign-in is possible.
 */
export const ADMIN_COOKIE = 'najem_admin';

const limiter = new LoginLimiter();

function settings() {
  const password = process.env.NAJEM_ADMIN_PASSWORD ?? '';
  const secret = process.env.NAJEM_ADMIN_SECRET ?? '';
  return { password, secret, configured: password.length >= 8 && secret.length >= MIN_SECRET_LENGTH };
}

export const adminConfigured = () => settings().configured;

/** True when the request carries a valid administrator session. */
export async function isAdmin(): Promise<boolean> {
  const { secret, configured } = settings();
  if (!configured) return false;
  const jar = await cookies();
  return verifySessionToken(jar.get(ADMIN_COOKIE)?.value, secret);
}

export function clientKey(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local';
}

/** Rejects cross-site state changes: the Origin of a POST/DELETE must be this site. */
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

export type SignInResult = { ok: true } | { ok: false; status: number; message: string };

export async function signIn(req: NextRequest, password: string): Promise<SignInResult> {
  const settingsNow = settings();
  if (!settingsNow.configured) return { ok: false, status: 503, message: 'لوحة الإدارة غير مفعّلة على هذا الخادم.' };

  const client = clientKey(req);
  const wait = limiter.blockedFor(client);
  if (wait > 0) {
    return { ok: false, status: 429, message: `محاولات كثيرة. حاول بعد ${Math.ceil(wait / 60000)} دقيقة.` };
  }
  if (!sameText(password, settingsNow.password)) {
    limiter.fail(client);
    return { ok: false, status: 401, message: 'كلمة المرور غير صحيحة.' };
  }

  limiter.succeed(client);
  const jar = await cookies();
  jar.set(ADMIN_COOKIE, createSessionToken(settingsNow.secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
  return { ok: true };
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  jar.delete(ADMIN_COOKIE);
}

/** Shared guard for the admin API routes: a session, and for writes a same-site origin. */
export async function adminGuard(req: NextRequest): Promise<Response | null> {
  if (!(await isAdmin())) return Response.json({ error: 'انتهت الجلسة. سجّل الدخول مرة أخرى.' }, { status: 401 });
  if (req.method !== 'GET' && !sameOrigin(req)) return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 });
  return null;
}
