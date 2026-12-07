import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import type { AdminPage, AdminWorkflow } from '@/types/admin';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const page = Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get('page')) || 1));
  const result = await backendRequest<AdminPage<AdminWorkflow>>(`admin/workflows?page=${page}`);
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
