import type { NextRequest } from 'next/server';
import { backendBaseUrl } from '@/lib/api/client';

/**
 * Passes one workspace call to Laravel with the server's token. The browser never sees the token
 * or the backend's address; only the listed areas pass, the path is checked piece by piece, and
 * error text from the backend is shown only when it is the backend's own Arabic message.
 */
export const WORKSPACE_AREAS = new Set(['docs', 'projects', 'bookings', 'recordings', 'voice', 'automations', 'voice-command', 'tools', 'notifications', 'outputs']);

const SAFE_PIECE = /^[A-Za-z0-9_-]{1,80}$/;
const UNREACHABLE = 'تعذر الوصول إلى خادم نجم حالياً. يرجى المحاولة لاحقاً.';
// Office result files (Word, PowerPoint, Excel) from the outputs box pass through as files too.
const PASS_TYPES = ['audio/', 'video/', 'image/', 'application/pdf', 'text/plain', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.'];

export function safePath(pieces: string[]): string | null {
  return pieces.length > 0 && pieces.length <= 6 && pieces.every((p) => SAFE_PIECE.test(p)) ? pieces.join('/') : null;
}

export async function relay(req: NextRequest, path: string, extra: { userId?: number; clientIp?: string; timeoutMs?: number } = {}): Promise<Response> {
  const base = backendBaseUrl();
  if (!base) return Response.json({ error: UNREACHABLE }, { status: 503 });
  const query = new URLSearchParams(req.nextUrl.searchParams);
  query.delete('user_id');
  if (extra.userId) query.set('user_id', String(extra.userId));

  const method = req.method.toUpperCase();
  const type = req.headers.get('content-type') ?? '';
  let body: BodyInit | undefined;
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = process.env.NAJEM_ORCHESTRATOR_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (extra.clientIp) headers['X-Najem-Client-Ip'] = extra.clientIp;
  const range = req.headers.get('range');
  if (range) headers.Range = range;

  if (method !== 'GET' && method !== 'HEAD') {
    if (type.startsWith('application/json')) {
      const json = await req.json().catch(() => ({}));
      body = JSON.stringify(extra.userId ? { ...(json && typeof json === 'object' ? json : {}), user_id: extra.userId } : json);
      headers['Content-Type'] = 'application/json';
    } else if (type.startsWith('multipart/form-data')) {
      const form = await req.formData();
      form.delete('user_id');
      if (extra.userId) form.set('user_id', String(extra.userId));
      body = form;
    } else {
      body = await req.arrayBuffer(); // recording chunks: the raw bytes
      headers['Content-Type'] = 'application/octet-stream';
    }
  }

  let response: Response;
  try {
    response = await fetch(`${base}/${path}${query.size ? `?${query}` : ''}`, {
      method, headers, body, cache: 'no-store', signal: AbortSignal.timeout(extra.timeoutMs ?? 60000),
    });
  } catch {
    return Response.json({ error: UNREACHABLE }, { status: 503 });
  }

  const answerType = response.headers.get('content-type') ?? '';
  if (PASS_TYPES.some((t) => answerType.startsWith(t)) && response.ok) {
    const out: Record<string, string> = { 'Content-Type': answerType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' };
    for (const h of ['content-length', 'content-range', 'accept-ranges', 'content-disposition']) {
      const v = response.headers.get(h);
      if (v) out[h] = v;
    }
    return new Response(response.body, { status: response.status, headers: out });
  }
  const data = await response.json().catch(() => null);
  if (response.ok) return Response.json(data, { status: response.status });
  const errors = data?.errors && typeof data.errors === 'object' ? Object.values(data.errors as Record<string, string[]>)[0]?.[0] : null;
  const message = typeof data?.message === 'string' && response.status < 500 ? data.message : response.status === 503 && typeof data?.message === 'string' ? data.message : UNREACHABLE;
  return Response.json({ error: errors ?? message, code: typeof data?.code === 'string' ? data.code : undefined }, { status: response.status });
}
