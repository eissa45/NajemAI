import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { firstError, type OrganizationSettings } from '@/types/settings';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const result = await backendRequest<OrganizationSettings>('settings');
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}

export async function PUT(req: NextRequest) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return Response.json({ error: 'بيانات غير صحيحة.' }, { status: 422 });

  const fields = ['organization_name', 'contact_name', 'phone', 'whatsapp', 'email', 'emirate', 'trade_license', 'trn'] as const;
  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    const value = (body as Record<string, unknown>)[field];
    payload[field] = typeof value === 'string' && value.trim() ? value.trim().slice(0, 255) : null;
  }
  const links = Array.isArray((body as { links?: unknown }).links) ? (body as { links: unknown[] }).links.slice(0, 20) : [];
  payload.links = links.map(link => {
    const l = (link ?? {}) as Record<string, unknown>;
    return { kind: String(l.kind ?? ''), label: String(l.label ?? '').slice(0, 80), url: String(l.url ?? '').trim().slice(0, 2048) };
  });

  const result = await backendRequest<OrganizationSettings>('settings', { method: 'PUT', body: payload });
  if (!result.ok) {
    const errors = (result.data as { errors?: Record<string, string[]> } | undefined)?.errors;
    return Response.json({ error: firstError(errors) ?? result.message, errors: errors ?? {} }, { status: result.status });
  }
  return Response.json(result.data);
}
