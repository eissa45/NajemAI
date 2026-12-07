import { NextRequest } from 'next/server';
import { adminGuard, currentUser } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { PROVIDER_IDS, type ProviderKeyStatus } from '@/types/providerKeys';

export const runtime = 'nodejs';

type Params = { params: Promise<{ provider: string }> };

const known = (provider: string) => (PROVIDER_IDS as readonly string[]).includes(provider);

/** Set or replace a key. It goes straight to the server, encrypted there, and is not echoed back. */
export async function PUT(req: NextRequest, { params }: Params) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const { provider } = await params;
  if (!known(provider)) return Response.json({ error: 'مزوّد غير معروف.' }, { status: 404 });
  const body = await req.json().catch(() => null);
  const key = typeof body?.key === 'string' ? body.key.trim().slice(0, 400) : '';
  if (!key) return Response.json({ error: 'الصق المفتاح أولاً.' }, { status: 422 });

  const by = (await currentUser())?.email;
  const result = await backendRequest<{ data: ProviderKeyStatus[] }>(`admin/provider-keys/${provider}`, { method: 'PUT', body: { key, by } });
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}

/** Remove the panel's key; the server's .env key, if any, applies again. */
export async function DELETE(req: NextRequest, { params }: Params) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const { provider } = await params;
  if (!known(provider)) return Response.json({ error: 'مزوّد غير معروف.' }, { status: 404 });
  const result = await backendRequest<{ data: ProviderKeyStatus[] }>(`admin/provider-keys/${provider}`, { method: 'DELETE' });
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
