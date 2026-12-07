import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import type { Performance } from '@/types/performance';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const days = req.nextUrl.searchParams.get('days');
  const window = days === '7' || days === '90' ? days : '30';
  const result = await backendRequest<Performance>(`performance?days=${window}`);
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
