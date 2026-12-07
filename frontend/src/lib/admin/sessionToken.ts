import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

/** How long an administrator stays signed in. */
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

/** Signing needs a long random secret; anything shorter leaves the admin area off. */
export const MIN_SECRET_LENGTH = 32;

const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest('base64url');

/** Compares two strings in constant time, whatever their lengths. */
export function sameText(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();
  return timingSafeEqual(digest(a), digest(b));
}

/** A signed "v1.<expiry ms>.<nonce>.<signature>" token, valid for SESSION_TTL_MS. */
export function createSessionToken(secret: string, now = Date.now()): string {
  const payload = `v1.${now + SESSION_TTL_MS}.${randomBytes(12).toString('base64url')}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySessionToken(token: string | undefined | null, secret: string, now = Date.now()): boolean {
  if (!token || secret.length < MIN_SECRET_LENGTH) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  const payload = parts.slice(0, 3).join('.');
  if (!sameText(sign(payload, secret), parts[3])) return false;
  const expires = Number(parts[1]);
  return Number.isFinite(expires) && expires > now && expires <= now + SESSION_TTL_MS;
}

/**
 * Failed sign-ins per client: after LIMIT failures in WINDOW_MS the client waits until the
 * window ends. Kept in memory, which is enough for one Node process.
 */
export class LoginLimiter {
  static readonly LIMIT = 5;
  static readonly WINDOW_MS = 15 * 60 * 1000;
  private readonly failures = new Map<string, { count: number; until: number }>();

  /** Milliseconds the client still has to wait, or 0. */
  blockedFor(client: string, now = Date.now()): number {
    const entry = this.failures.get(client);
    if (!entry || entry.until <= now) return 0;
    return entry.count >= LoginLimiter.LIMIT ? entry.until - now : 0;
  }

  fail(client: string, now = Date.now()): void {
    const entry = this.failures.get(client);
    if (!entry || entry.until <= now) this.failures.set(client, { count: 1, until: now + LoginLimiter.WINDOW_MS });
    else entry.count += 1;
    if (this.failures.size > 10_000) {
      for (const [key, value] of this.failures) if (value.until <= now) this.failures.delete(key);
    }
  }

  succeed(client: string): void {
    this.failures.delete(client);
  }
}

/** The signed-in account carried in the session cookie. */
export type SessionUser = { id: number; name: string; email: string; role: 'admin' | 'user' };

export const ADMIN_DOMAIN = 'najemai.ae';

/** Administrators are @najemai.ae accounts only, whatever any other field says. */
export const isAdminEmail = (email: string) => email.trim().toLowerCase().endsWith(`@${ADMIN_DOMAIN}`);

/** A signed "v2.<base64url JSON>.<signature>" token for an account, valid for SESSION_TTL_MS. */
export function createUserToken(user: SessionUser, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...user, exp: now + SESSION_TTL_MS, n: randomBytes(6).toString('base64url') })).toString('base64url');
  const payload = `v2.${body}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function readUserToken(token: string | undefined | null, secret: string, now = Date.now()): SessionUser | null {
  if (!token || secret.length < MIN_SECRET_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v2') return null;
  if (!sameText(sign(`${parts[0]}.${parts[1]}`, secret), parts[2])) return null;
  try {
    const data = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!Number.isFinite(data.exp) || data.exp <= now || data.exp > now + SESSION_TTL_MS) return null;
    if (typeof data.email !== 'string' || typeof data.name !== 'string' || !Number.isInteger(data.id)) return null;
    const role = data.role === 'admin' && isAdminEmail(data.email) ? 'admin' : 'user';
    return { id: data.id, name: data.name, email: data.email, role };
  } catch {
    return null;
  }
}
