import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import type { ProviderKeyStatus } from '@/types/providerKeys';

export const runtime = 'nodejs';

/** Where each language-model key comes from. The keys themselves never reach the browser. */
export async function GET(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const result = await backendRequest<{ data: ProviderKeyStatus[] }>('admin/provider-keys');
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
