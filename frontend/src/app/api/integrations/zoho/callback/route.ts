import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { currentUser } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';

export const runtime = 'nodejs';

const RETURN_COOKIE = 'najem_zoho_return';

/**
 * Zoho sends the person back here after the consent page. The code is traded for tokens by the
 * backend, which also checks that the state was issued to this same signed-in account.
 */
export async function GET(req: NextRequest) {
  const jar = await cookies();
  const locale = jar.get(RETURN_COOKIE)?.value === 'en' ? 'en' : 'ar';
  jar.delete({ name: RETURN_COOKIE, path: '/api/integrations/zoho' });
  // Behind a proxy the request origin can be internal; the public address is the one to return to.
  const site = process.env.NAJEM_PUBLIC_URL?.trim().replace(/\/+$/, '') || req.nextUrl.origin;
  const back = (result: 'connected' | 'failed' | 'cancelled' | 'signin') =>
    Response.redirect(new URL(`/${locale}/account?zoho=${result}#zoho-books`, site), 303);

  const user = await currentUser();
  if (!user) return back('signin');
  const params = req.nextUrl.searchParams;
  if (params.get('error')) return back('cancelled');
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state || code.length > 500 || state.length > 2000) return back('failed');

  const result = await backendRequest('account/connect/zoho/callback', {
    method: 'POST',
    body: { user_id: user.id, code, state, accounts_server: params.get('accounts-server') },
    timeoutMs: 30_000,
  });
  return back(result.ok ? 'connected' : 'failed');
}
