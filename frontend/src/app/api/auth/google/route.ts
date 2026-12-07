import { createHash, randomBytes } from 'crypto';
import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { googleConfigured } from '@/lib/admin/session';
import { safeNextPath } from '@/lib/auth/nextPath';

export const runtime = 'nodejs';

const OAUTH_COOKIE = 'najem_oauth';

/** Starts "Continue with Google": a one-time state and a PKCE verifier, then off to Google. */
export async function GET(req: NextRequest) {
  const next = safeNextPath(req.nextUrl.searchParams.get('next'));
  if (!googleConfigured()) return Response.redirect(new URL(`${next}${next.includes('?') ? '&' : '?'}google=off`, req.nextUrl.origin), 303);

  const state = randomBytes(18).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const jar = await cookies();
  jar.set(OAUTH_COOKIE, Buffer.from(JSON.stringify({ state, verifier, next })).toString('base64url'), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth/google',
    maxAge: 600,
  });

  const base = process.env.NAJEM_PUBLIC_URL!.trim().replace(/\/+$/, '');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: `${base}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return Response.redirect(url, 303);
}
