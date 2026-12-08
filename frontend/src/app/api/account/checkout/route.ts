import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';


/** Starts paying for one month of a plan: answers with the payment page to send the browser to. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const planId = wholeId(body.plan_id);
  if (!planId) return Response.json({ error: 'اختر باقة.' }, { status: 422 });
  const locale = body.locale === 'en' ? 'en' : 'ar';

  return forward(await backendRequest('account/checkout', {
    method: 'POST',
    body: { user_id: (await currentUser())!.id, plan_id: planId, return_url: `${process.env.NAJEM_PUBLIC_URL?.trim().replace(/\/+$/, '') || req.nextUrl.origin}/${locale}/account` },
    timeoutMs: 30000,
  }));
}
