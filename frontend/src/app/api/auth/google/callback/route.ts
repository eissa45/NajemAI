import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { googleConfigured, startSession } from '@/lib/admin/session';
import type { SessionUser } from '@/lib/admin/sessionToken';
import { backendRequest } from '@/lib/api/client';
import { googleClaims, safeNextPath } from '@/lib/auth/nextPath';

export const runtime = 'nodejs';

const OAUTH_COOKIE = 'najem_oauth';

/** Google sends the person back here with a code; we trade it for their verified identity. */
export async function GET(req: NextRequest) {
  const jar = await cookies();
  const raw = jar.get(OAUTH_COOKIE)?.value;
  jar.delete({ name: OAUTH_COOKIE, path: '/api/auth/google' });

  let saved: { state?: string; verifier?: string; next?: string } = {};
  try {
    saved = raw ? JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) : {};
  } catch {
    saved = {};
  }
  const next = safeNextPath(saved.next);
  // Behind a proxy the request origin can be internal; the public address is the one to return to.
  const site = process.env.NAJEM_PUBLIC_URL?.trim().replace(/\/+$/, '') || req.nextUrl.origin;
  const fail = () => Response.redirect(new URL(`${next}${next.includes('?') ? '&' : '?'}google=failed`, site), 303);

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  if (!googleConfigured() || !code || !state || !saved.state || state !== saved.state || !saved.verifier) return fail();

  const clientId = process.env.GOOGLE_CLIENT_ID!.trim();
  let idToken = '';
  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
        redirect_uri: `${site}/api/auth/google/callback`,
        grant_type: 'authorization_code',
        code_verifier: saved.verifier,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return fail();
    idToken = String((await response.json())?.id_token ?? '');
  } catch {
    return fail();
  }

  // The token came straight from Google over TLS, so its claims can be read as issued.
  const claims = googleClaims(idToken, clientId);
  if (!claims || !claims.email_verified) return fail();

  const result = await backendRequest<{ user: SessionUser }>('auth/google', { method: 'POST', body: claims });
  if (!result.ok) return fail();
  await startSession(result.data.user);
  return Response.redirect(new URL(next, site), 303);
}
