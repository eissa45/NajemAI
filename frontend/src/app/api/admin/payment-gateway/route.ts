import { NextRequest } from 'next/server';
import { adminGuard, currentUser } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  return forward(await backendRequest('admin/payment-gateway'));
}

/** Sets the Ziina API token (sent straight to the server, encrypted there, never echoed back) or the test switch. */
export async function PUT(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const token = typeof body.token === 'string' ? body.token.trim().slice(0, 2000) : '';
  const payload: Record<string, unknown> = { by: (await currentUser())?.email };
  if (token) {
    const site = process.env.NAJEM_PUBLIC_URL?.trim().replace(/\/+$/, '') || req.nextUrl.origin;
    payload.token = token;
    payload.webhook_url = `${site}/api/payments/ziina`;
  }
  if (typeof body.test === 'boolean') payload.test = body.test;
  if (!token && typeof body.test !== 'boolean') return Response.json({ error: 'الصق المفتاح أولاً.' }, { status: 422 });
  return forward(await backendRequest('admin/payment-gateway', { method: 'PUT', body: payload, timeoutMs: 30000 }));
}

export async function DELETE(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  return forward(await backendRequest('admin/payment-gateway', { method: 'DELETE' }));
}
