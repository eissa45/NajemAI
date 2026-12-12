/**
 * Server-side client for the Laravel orchestration API (/api/v1).
 *
 * Only the Next.js route handlers in src/app/api/orchestrator and src/app/api/invoices
 * use this; the token never reaches the browser.
 *
 *   local:    NAJEM_API_BASE_URL unset → http://localhost:8000/api/v1
 *   staging:  NAJEM_API_BASE_URL=https://staging.najemai.ae/api/v1
 *   both:     NAJEM_ORCHESTRATOR_TOKEN = the Laravel side's NAJEM_ORCHESTRATOR_TOKEN
 *
 * In production a missing base URL is treated as "backend not configured"
 * instead of silently pointing at localhost.
 */

import { headers } from 'next/headers';

const LOCAL_DEFAULT = 'http://localhost:8000/api/v1';

/**
 * The visitor's own address, for the backend's per-person limits on calls with no account
 * (sign-in, sign-up, a visitor's chat). It is X-Real-IP, which the site's nginx sets to the
 * connecting peer; failing that, the last X-Forwarded-For entry, the one nginx appended. Never the
 * first entry: nginx appends to what the client sent, so a client can write that one itself.
 * Outside a request (a build, a script) there is none, and the backend falls back to this server's address.
 */
async function clientIpHeader(): Promise<Record<string, string>> {
  try {
    const h = await headers();
    const ip = h.get('x-real-ip')?.trim() || h.get('x-forwarded-for')?.split(',').pop()?.trim();
    return ip ? { 'X-Najem-Client-Ip': ip.slice(0, 64) } : {};
  } catch {
    return {};
  }
}

export type BackendResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; message: string; reachable: boolean; data?: unknown };

export function backendBaseUrl(): string | null {
  const configured = process.env.NAJEM_API_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  return process.env.NODE_ENV === 'production' ? null : LOCAL_DEFAULT;
}

const UNREACHABLE = 'تعذر الوصول إلى خادم نجم حالياً. يرجى المحاولة لاحقاً.';

export async function backendRequest<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; timeoutMs?: number } = {},
): Promise<BackendResult<T>> {
  const base = backendBaseUrl();
  if (!base) return { ok: false, status: 503, message: UNREACHABLE, reachable: false };

  const token = process.env.NAJEM_ORCHESTRATOR_TOKEN?.trim();
  let response: Response;
  try {
    response = await fetch(`${base}/${path.replace(/^\/+/, '')}`, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(await clientIpHeader()),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(init.timeoutMs ?? 15000),
    });
  } catch {
    return { ok: false, status: 503, message: UNREACHABLE, reachable: false };
  }

  const data = await response.json().catch(() => null);
  if (response.ok) return { ok: true, status: response.status, data: data as T };

  // Laravel's own messages on these routes are written in Arabic for users;
  // anything else (HTML error pages, stack traces) is replaced.
  const message = typeof data?.message === 'string' && response.status < 500 ? data.message : UNREACHABLE;
  return { ok: false, status: response.status, message, reachable: true, data };
}

/**
 * Raw call for uploads and downloads: multipart bodies go through untouched and the response
 * is returned as is. Callers must not pass the backend's error text to the browser unread.
 */
export async function backendRaw(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: FormData; timeoutMs?: number } = {},
): Promise<Response | null> {
  const base = backendBaseUrl();
  if (!base) return null;
  const token = process.env.NAJEM_ORCHESTRATOR_TOKEN?.trim();
  try {
    return await fetch(`${base}/${path.replace(/^\/+/, '')}`, {
      method: init.method ?? 'GET',
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await clientIpHeader()) },
      body: init.body,
      cache: 'no-store',
      signal: AbortSignal.timeout(init.timeoutMs ?? 60000),
    });
  } catch {
    return null;
  }
}
