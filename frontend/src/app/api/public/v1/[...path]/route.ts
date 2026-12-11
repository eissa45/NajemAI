import { NextRequest } from 'next/server';
import {
  ask, decideApproval, DEPTHS, isActor, keyFrom, listAgents, listApprovals, listWorkflows, me, resolveKey, runWorkflow, workflowRuns, type Outcome,
} from '@/lib/connect/core';
import { CORS } from '@/lib/mcp/server';
import { openApi } from '@/lib/connect/openapi';

export const runtime = 'nodejs';
export const maxDuration = 300;

type Context = { params: Promise<{ path: string[] }> };

/**
 * Najem's public REST API, for any app, automation tool or AI provider (OpenAI GPT actions,
 * Gemini, Zapier, Make, n8n, a mobile app…). Every call carries `Authorization: Bearer nj_…`.
 *
 *   GET  /api/public/v1/me
 *   GET  /api/public/v1/workflows
 *   POST /api/public/v1/workflows/{id}/run     { "text"?: string, "amount_aed"?: number }
 *   GET  /api/public/v1/workflows/{id}/runs
 *   POST /api/public/v1/ask                    { "question": string, "depth"?: "low"|"medium"|"high" }
 *   GET  /api/public/v1/agents?q=…
 *   GET  /api/public/v1/approvals?limit=&cursor=              (key with approvals:read)
 *   POST /api/public/v1/approvals/{id}/approve  { "idempotency_key": string, "note"?: string }   (approvals:write)
 *   POST /api/public/v1/approvals/{id}/reject   { "idempotency_key": string, "reason"?: string } (approvals:write)
 *   GET  /api/public/v1/openapi.json           (no key needed)
 */
const reply = (outcome: Outcome) =>
  outcome.ok
    ? Response.json(outcome.data, { status: outcome.status, headers: CORS })
    : Response.json({ error: outcome.error }, { status: outcome.status, headers: { ...CORS, ...(outcome.status === 401 ? { 'WWW-Authenticate': 'Bearer realm="najem"' } : {}) } });

const notFound = () => reply({ ok: false, status: 404, error: 'لا يوجد هذا المسار في واجهة نجم. راجع /api/public/v1/openapi.json' });

function origin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') ?? 'https';
  return host && !/^(localhost|127\.)/.test(host) ? `${proto}://${host}` : 'https://najemai.ae';
}

async function body(req: NextRequest): Promise<Record<string, unknown> | null> {
  const raw = await req.text();
  if (raw.length > 60_000) return null;
  try {
    const parsed = raw.trim() ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function handle(req: NextRequest, { params }: Context) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const path = (await params).path;
  if (req.method === 'GET' && path.join('/') === 'openapi.json') {
    return Response.json(openApi(origin(req)), { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
  }

  const actor = await resolveKey(keyFrom(req.headers));
  if (!isActor(actor)) return reply(actor);

  const [first, second, third] = path;
  const id = Number(second);
  const validId = Number.isInteger(id) && id > 0;

  if (req.method === 'GET' && path.length === 1 && first === 'me') return reply(me(actor));
  if (req.method === 'GET' && path.length === 1 && first === 'workflows') return reply(await listWorkflows(actor));
  if (req.method === 'GET' && path.length === 1 && first === 'agents') return reply(await listAgents(req.nextUrl.searchParams.get('q')?.slice(0, 200) ?? ''));
  if (first === 'workflows' && validId && path.length === 3 && third === 'runs' && req.method === 'GET') return reply(await workflowRuns(actor, id));

  if (req.method === 'POST' && first === 'workflows' && validId && path.length === 3 && third === 'run') {
    const input = await body(req);
    if (!input) return reply({ ok: false, status: 422, error: 'أرسل JSON فيه text أو amount_aed.' });
    const run: { text?: string; amount_aed?: number } = {};
    if (typeof input.text === 'string') run.text = input.text.slice(0, 20000);
    if (typeof input.amount_aed === 'number' && input.amount_aed >= 0 && input.amount_aed <= 100_000_000) run.amount_aed = input.amount_aed;
    return reply(await runWorkflow(actor, id, run));
  }

  if (req.method === 'GET' && path.length === 1 && first === 'approvals') {
    const limit = Number(req.nextUrl.searchParams.get('limit'));
    const cursor = Number(req.nextUrl.searchParams.get('cursor'));
    return reply(await listApprovals(actor, {
      limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 50) : undefined,
      cursor: Number.isInteger(cursor) && cursor > 0 ? cursor : undefined,
    }));
  }

  if (req.method === 'POST' && first === 'approvals' && validId && path.length === 3 && (third === 'approve' || third === 'reject')) {
    const input = await body(req);
    if (!input) return reply({ ok: false, status: 422, error: 'أرسل JSON فيه idempotency_key.' });
    const key = typeof input.idempotency_key === 'string' ? input.idempotency_key.trim() : '';
    const text = third === 'approve' ? input.note : (input.reason ?? input.note);
    return reply(await decideApproval(actor, id, third, { idempotency_key: key, note: typeof text === 'string' ? text : undefined }));
  }

  if (req.method === 'POST' && path.length === 1 && first === 'ask') {
    const input = await body(req);
    const question = typeof input?.question === 'string' ? input.question.trim() : '';
    if (!question) return reply({ ok: false, status: 422, error: 'أرسل JSON فيه question.' });
    const depth = DEPTHS.includes(input?.depth as (typeof DEPTHS)[number]) ? (input!.depth as (typeof DEPTHS)[number]) : 'medium';
    return reply(await ask(actor, question, depth, input?.private === true));
  }

  return notFound();
}

export { handle as GET, handle as POST, handle as OPTIONS };
