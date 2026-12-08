import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { forward, wholeId } from '@/lib/api/forward';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const page = wholeId(req.nextUrl.searchParams.get('page')) ?? 1;
  return forward(await backendRequest(`admin/accounts?page=${page}`));
}
