import { NextRequest } from 'next/server';
import { z } from 'zod';
import { backendRequest } from '@/lib/api/client';
import { forward } from '@/lib/api/forward';

export const runtime = 'nodejs';

/**
 * Public webhook of a switched-on workflow, for other systems (a form, a mail rule, Zapier…).
 * No session: the 48-character token in the address is the credential, and Laravel checks it.
 * Body: { "text": "...", "amount_aed": 1234, "data": { ... } }, all optional.
 */
const input = z.object({
  text: z.string().max(20000).optional(),
  amount_aed: z.number().min(0).max(100_000_000).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
}).strict();

type Context = { params: Promise<{ token: string }> };

export async function POST(req: NextRequest, { params }: Context) {
  const { token } = await params;
  if (!/^[A-Za-z0-9]{48}$/.test(token)) return Response.json({ error: 'هذا الرابط غير مفعّل.' }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 60_000) return Response.json({ error: 'الطلب أكبر من المسموح.' }, { status: 413 });
  let parsed: z.infer<typeof input>;
  try {
    parsed = input.parse(raw.trim() ? JSON.parse(raw) : {});
  } catch {
    return Response.json({ error: 'أرسل JSON فيه text أو amount_aed أو data.' }, { status: 422 });
  }
  return forward(await backendRequest(`hooks/workflows/${token}`, { method: 'POST', body: parsed, timeoutMs: 200_000 }));
}
