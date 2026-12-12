import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/** Remembers the page's language for the return from Foodics. */
const FOODICS_RETURN_COOKIE = 'najem_foodics_return';

/** The Foodics consent page to open; Foodics sends the person back to /api/integrations/foodics/callback. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const { locale } = (await req.json().catch(() => ({}))) as { locale?: unknown };
  const result = await backendRequest('account/connect/foodics/start', { method: 'POST', body: { user_id: (await currentUser())!.id } });
  if (result.ok) {
    (await cookies()).set(FOODICS_RETURN_COOKIE, locale === 'en' ? 'en' : 'ar', {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/integrations/foodics', maxAge: 15 * 60,
    });
  }
  const response = forward(result);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
