import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { backendRequest } from '@/lib/api/client';
import { firstError } from '@/types/settings';
import { CHAT_MODES, CHAT_PROVIDERS, DEPTHS, type ChatReply, CHAT_ASSISTANTS } from '@/types/chat';

export const runtime = 'nodejs';

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

/** Najem Bot: forwards the conversation to Laravel, which masks it and picks the model. */
export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: 'بيانات غير صحيحة.' }, { status: 422 });

  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-40)
    .map(m => (m ?? {}) as Record<string, unknown>)
    .filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: String(m.content).slice(0, 20000) }));
  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return Response.json({ error: 'اكتب رسالتك.' }, { status: 422 });
  }

  const attachments = (Array.isArray(body.attachments) ? body.attachments : [])
    .slice(0, 5)
    .map(a => (a ?? {}) as Record<string, unknown>)
    .filter(a => typeof a.name === 'string' && typeof a.text === 'string' && a.text)
    .map(a => ({ name: String(a.name).slice(0, 200), text: String(a.text).slice(0, 120000) }));

  const result = await backendRequest<ChatReply>('chat', {
    method: 'POST',
    body: {
      messages,
      attachments,
      depth: pick(body.depth, DEPTHS, 'medium'),
      mode: pick(body.mode, CHAT_MODES, 'chat'),
      provider: pick(body.provider, CHAT_PROVIDERS, 'auto'),
      private: body.private === true,
      assistant: pick(body.assistant, CHAT_ASSISTANTS, 'gov'),
      user_id: (await currentUser())?.id,
    },
    // Several providers may be tried in turn at the deepest level.
    timeoutMs: 600_000,
  });
  if (!result.ok) {
    const errors = (result.data as { errors?: Record<string, string[]> } | undefined)?.errors;
    return Response.json({ error: firstError(errors) ?? result.message }, { status: result.status });
  }
  return Response.json(result.data);
}
