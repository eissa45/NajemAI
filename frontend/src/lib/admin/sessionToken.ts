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
