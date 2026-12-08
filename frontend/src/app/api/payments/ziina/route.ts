import { NextRequest } from 'next/server';
import { backendRequest } from '@/lib/api/client';

export const runtime = 'nodejs';

/**
 * Ziina's webhook. The raw body and its signature go to the server, which checks the signature
 * against the secret it registered with Ziina and then reads the payment back from Ziina.
 */
export async function POST(req: NextRequest) {
  const body = await req.text();
  if (!body || body.length > 20000) return Response.json({ error: 'bad request' }, { status: 400 });
  const result = await backendRequest('payments/ziina/webhook', {
    method: 'POST',
    body: { body, signature: req.headers.get('x-hmac-signature') },
    timeoutMs: 30000,
  });
  if (result.ok) return Response.json({ ok: true });
  // A refused signature stays refused; anything else asks Ziina to try again.
  return Response.json({ error: result.status === 403 ? 'forbidden' : 'retry' }, { status: result.status === 403 ? 403 : 503 });
}
