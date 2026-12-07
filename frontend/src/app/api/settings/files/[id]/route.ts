import { NextRequest } from 'next/server';
import { adminGuard } from '@/lib/admin/session';
import { backendRaw, backendRequest } from '@/lib/api/client';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

const id = async (params: Context['params']) => {
  const { id: raw } = await params;
  return /^\d{1,10}$/.test(raw) ? raw : null;
};

/** Download a memory file. */
export async function GET(req: NextRequest, { params }: Context) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const fileId = await id(params);
  if (!fileId) return Response.json({ error: 'الملف غير موجود.' }, { status: 404 });

  const response = await backendRaw(`settings/files/${fileId}`);
  if (!response || !response.ok || !response.body) {
    return Response.json({ error: 'الملف غير موجود.' }, { status: response?.status === 404 ? 404 : 503 });
  }
  return new Response(response.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': response.headers.get('content-disposition') ?? 'attachment',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = await adminGuard(req);
  if (denied) return denied;
  const fileId = await id(params);
  if (!fileId) return Response.json({ error: 'الملف غير موجود.' }, { status: 404 });

  const result = await backendRequest<{ deleted: boolean }>(`settings/files/${fileId}`, { method: 'DELETE' });
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json(result.data);
}
