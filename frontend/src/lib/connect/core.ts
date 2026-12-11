import { backendRequest, type BackendResult } from '@/lib/api/client';

/**
 * What another app or AI assistant can do with a personal Najem key. Shared by the public REST API
 * (/api/public/v1) and the MCP server (/api/mcp): both resolve the key first, then act as its owner.
 */

export const SCOPES = ['workflows:read', 'workflows:run', 'approvals:read', 'approvals:write'] as const;
export type Scope = (typeof SCOPES)[number];

/** The key's owner, the key's id, and what the key may do (keys made before scopes may read and run). */
export type Actor = { user_id: number; admin: boolean; name: string; key_id?: number; scopes?: string[] };

const LEGACY: Scope[] = ['workflows:read', 'workflows:run', 'approvals:read'];

export const can = (actor: Actor, scope: Scope) => (actor.scopes ?? LEGACY).includes(scope);

const SCOPE_REFUSAL: Record<Scope, string> = {
  'workflows:read': 'هذا المفتاح لا يملك صلاحية قراءة سير العمل.',
  'workflows:run': 'هذا المفتاح للقراءة فقط، ولا يستطيع تشغيل سير العمل.',
  'approvals:read': 'هذا المفتاح لا يملك صلاحية قراءة طلبات الاعتماد.',
  'approvals:write': 'هذا المفتاح لا يملك صلاحية الاعتماد أو الرفض. أنشئ مفتاحاً بصلاحية «تشغيل واعتماد» من الإعدادات ← طريقة ربط نجم.',
};

/** A 403 when the key may not do this, or null. */
export const refusal = (actor: Actor, scope: Scope): Failure | null =>
  can(actor, scope) ? null : { ok: false, status: 403, error: SCOPE_REFUSAL[scope] };

export type Failure = { ok: false; status: number; error: string };
export type Outcome = { ok: true; status: number; data: unknown } | Failure;

const KEY = /^nj_[A-Za-z0-9]{40}$/;

/** The key from `Authorization: Bearer nj_…` or `X-Najem-Key`, if it is shaped like one. */
export function keyFrom(headers: Headers): string | null {
  // «Bearer nj_…», or the bare key: some clients (the xAI API's mcp tool, for one) send the token as it is.
  const authorization = headers.get('authorization')?.trim() ?? '';
  const bearer = authorization.match(/^Bearer\s+(\S+)$/i)?.[1] ?? (KEY.test(authorization) ? authorization : undefined);
  const key = (bearer ?? headers.get('x-najem-key') ?? '').trim();
  return KEY.test(key) ? key : null;
}

export const looksLikeKey = (value: string) => KEY.test(value);

// Per-key limit, kept in this server process: the backend sees every call as coming from the BFF.
const WINDOW_MS = 60_000;
const PER_MINUTE = 60;
const seen = new Map<string, number[]>();

export function overLimit(key: string, now = Date.now()): boolean {
  const recent = (seen.get(key) ?? []).filter(time => now - time < WINDOW_MS);
  recent.push(now);
  seen.set(key, recent);
  if (seen.size > 5000) for (const [k, times] of seen) if (times.every(time => now - time >= WINDOW_MS)) seen.delete(k);
  return recent.length > PER_MINUTE;
}

export async function resolveKey(key: string | null): Promise<Actor | Failure> {
  if (!key) return { ok: false, status: 401, error: 'أرسل مفتاح نجم في Authorization: Bearer nj_…' };
  if (overLimit(key)) return { ok: false, status: 429, error: 'تجاوزت 60 طلباً في الدقيقة لهذا المفتاح. انتظر قليلاً.' };
  const result = await backendRequest<Actor>('connect/resolve', { method: 'POST', body: { key } });
  if (!result.ok) return { ok: false, status: result.status === 401 ? 401 : result.status, error: result.message };
  return result.data;
}

export const isActor = (value: Actor | Failure): value is Actor => 'user_id' in value;

function outcome<T>(result: BackendResult<T>, shape: (data: T) => unknown = data => data): Outcome {
  if (result.ok) return { ok: true, status: result.status, data: shape(result.data) };
  const errors = (result.data as { errors?: Record<string, string[]> } | undefined)?.errors;
  const first = errors ? Object.values(errors)[0]?.[0] : undefined;
  return { ok: false, status: result.status, error: first ?? result.message };
}

type Workflow = {
  id: number; name: string; status: string; trigger: string; notify: string; active: boolean;
  next_run_at: string | null; last_run_at: string | null; agents: { id: string; name_ar: string; name_en: string }[];
};
type Run = { id: number; source: string; status: string; decision: string | null; amount_aed: number | null; output: string | null; created_at: string | null };

const workflowRow = (w: Workflow) => ({
  id: w.id, name: w.name, status: w.status, trigger: w.trigger, notify: w.notify, active: w.active,
  next_run_at: w.next_run_at, last_run_at: w.last_run_at, agents: w.agents.map(a => a.name_ar || a.name_en || a.id),
});
const runRow = (r: Run) => ({ id: r.id, source: r.source, status: r.status, decision: r.decision, amount_aed: r.amount_aed, output: r.output, created_at: r.created_at });

export function me(actor: Actor): Outcome {
  return { ok: true, status: 200, data: { name: actor.name, role: actor.admin ? 'admin' : 'user', scopes: actor.scopes ?? LEGACY } };
}

export async function listWorkflows(actor: Actor): Promise<Outcome> {
  const denied = refusal(actor, 'workflows:read');
  if (denied) return denied;
  const result = await backendRequest<{ data: Workflow[]; total: number }>(`workflows?user_id=${actor.user_id}${actor.admin ? '&admin=1' : ''}`);
  return outcome(result, data => ({ total: data.total, workflows: data.data.map(workflowRow) }));
}

export async function runWorkflow(actor: Actor, id: number, input: { text?: string; amount_aed?: number }): Promise<Outcome> {
  const denied = refusal(actor, 'workflows:run');
  if (denied) return denied;
  const result = await backendRequest<{ run: Run; workflow: Workflow }>(`workflows/${id}/run`, {
    method: 'POST',
    body: { ...input, user_id: actor.user_id, admin: actor.admin, ...(actor.key_id ? { key_id: actor.key_id } : {}) },
    timeoutMs: 200_000,
  });
  return outcome(result, data => ({ run: runRow(data.run), workflow: workflowRow(data.workflow) }));
}

export async function workflowRuns(actor: Actor, id: number): Promise<Outcome> {
  const denied = refusal(actor, 'workflows:read');
  if (denied) return denied;
  const result = await backendRequest<{ data: Run[] }>(`workflows/${id}/runs?user_id=${actor.user_id}${actor.admin ? '&admin=1' : ''}`);
  return outcome(result, data => ({ runs: data.data.map(runRow) }));
}

type Approval = {
  approval_id: number; run_id: number; workflow_id: number; workflow_name: string; amount_aed: number | null; currency: string;
  limit_aed: number; summary_ar: string; summary_en: string; requested_at: string | null; expires_at: string | null;
  status: string; decided_at: string | null; note: string | null;
};

const actorQuery = (actor: Actor) => `user_id=${actor.user_id}&key_id=${actor.key_id ?? 0}${actor.admin ? '&admin=1' : ''}`;

/** Runs of the account's workflows that wait for approval, newest first. */
export async function listApprovals(actor: Actor, page: { limit?: number; cursor?: number } = {}): Promise<Outcome> {
  const denied = refusal(actor, 'approvals:read');
  if (denied) return denied;
  const extra = (page.limit ? `&limit=${page.limit}` : '') + (page.cursor ? `&cursor=${page.cursor}` : '');
  const result = await backendRequest<{ approvals: Approval[]; next_cursor: number | null }>(`approvals?${actorQuery(actor)}${extra}`);
  return outcome(result);
}

export const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,100}$/;

/** Approves or rejects one waiting run, once; repeating it with the same idempotency key changes nothing. */
export async function decideApproval(actor: Actor, id: number, decision: 'approve' | 'reject', input: { idempotency_key: string; note?: string }): Promise<Outcome> {
  const denied = refusal(actor, 'approvals:write');
  if (denied) return denied;
  if (!IDEMPOTENCY_KEY.test(input.idempotency_key)) {
    return { ok: false, status: 422, error: 'idempotency_key نص فريد من 8 إلى 100 حرف: أحرف إنجليزية وأرقام و . _ : - فقط.' };
  }
  const result = await backendRequest<{ approval: Approval; replayed: boolean }>(`approvals/${id}/${decision}`, {
    method: 'POST',
    body: { user_id: actor.user_id, key_id: actor.key_id ?? 0, admin: actor.admin, idempotency_key: input.idempotency_key, ...(input.note ? { note: input.note.slice(0, 500) } : {}) },
  });
  return outcome(result);
}

export const DEPTHS = ['low', 'medium', 'high'] as const;

/** `sensitive` keeps the question on Najem's server: no cloud model sees it. */
export async function ask(actor: Actor, question: string, depth: (typeof DEPTHS)[number] = 'medium', sensitive = false): Promise<Outcome> {
  const result = await backendRequest<{ answer: string; agents: { name: string }[]; sources: { name: string }[]; legal_context: boolean; private?: boolean }>('chat', {
    method: 'POST',
    body: { messages: [{ role: 'user', content: question.slice(0, 20000) }], attachments: [], depth, mode: 'chat', provider: 'auto', private: sensitive, user_id: actor.user_id },
    timeoutMs: 280_000,
  });
  return outcome(result, data => ({
    answer: data.answer,
    agents: data.agents.map(a => a.name),
    sources: data.sources.map(s => s.name),
    legal_context: data.legal_context,
    private: data.private === true,
  }));
}

type Agent = { id: string; name_ar?: string; name_en?: string; company?: string; keywords?: string[] };

export async function listAgents(query = ''): Promise<Outcome> {
  const result = await backendRequest<{ agents: Agent[]; agent_count: number }>('orchestrator/catalog');
  return outcome(result, data => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = data.agents.filter(agent => {
      const text = [agent.id, agent.name_ar, agent.name_en, agent.company, ...(agent.keywords ?? [])].join(' ').toLowerCase();
      return words.every(word => text.includes(word));
    });
    return {
      total: data.agent_count,
      matched: matches.length,
      agents: matches.slice(0, 25).map(a => ({ id: a.id, name_ar: a.name_ar, name_en: a.name_en, company: a.company })),
    };
  });
}
