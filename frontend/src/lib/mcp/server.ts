import {
  ask, decideApproval, DEPTHS, isActor, listAgents, listApprovals, listWorkflows, me, resolveKey, runWorkflow, workflowRuns,
  type Actor, type Outcome,
} from '@/lib/connect/core';

/**
 * Najem's MCP server (Model Context Protocol, Streamable HTTP transport, JSON answers).
 * Any assistant that speaks MCP (Claude, ChatGPT, Gemini, Cursor, n8n…) can use it with a personal key,
 * sent as `Authorization: Bearer nj_…`, or inside the address for apps that only take a URL.
 */

export const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
const SERVER = { name: 'najem', title: 'Najem AI — نجم', version: '1.0.0' };

const INSTRUCTIONS =
  'Najem (نجم) is a UAE business assistant with 196 specialist agents. ' +
  'Use najem_ask for questions about UAE business, tax, HR, legal, real estate and marketing, answered from the account\'s own organisation memory. ' +
  'Use najem_list_workflows, then najem_run_workflow to run one of the account\'s saved automations; najem_workflow_runs reads past results. ' +
  'A run whose amount is above the workflow\'s limit waits for approval: najem_list_pending_approvals lists them, and najem_approve_run or najem_reject_run decides one, ' +
  'only when the user has clearly said so for that exact request; never decide on your own. ' +
  'Answers are in Arabic unless asked otherwise. Personal data such as Emirates ID and IBAN is masked by the server.';

type Json = Record<string, unknown>;
type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Json };

export const TOOLS = [
  {
    name: 'najem_ask',
    title: 'Ask Najem',
    description: 'Ask Najem a question. It picks the right specialist agents, reads the account\'s organisation memory and answers (Arabic by default). Use for UAE tax, VAT, corporate tax, HR and labour law, contracts, real estate, marketing and operations.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The question or task, in Arabic or English.', maxLength: 20000 },
        depth: { type: 'string', enum: [...DEPTHS], description: 'low = quick, medium = default, high = thorough and slower.' },
        private: { type: 'boolean', description: "true keeps the question on Najem's own server: no model sees it, and the answer comes from the account's files only." },
      },
      required: ['question'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'najem_list_workflows',
    title: 'List saved workflows',
    description: 'The account\'s saved Najem workflows (automations): id, name, trigger, whether it is switched on, and its agents.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'najem_run_workflow',
    title: 'Run a workflow',
    description: 'Runs one of the account\'s saved workflows now and returns its report. It counts toward the plan\'s daily runs and sends the workflow\'s usual notifications. Amounts above the workflow\'s limit wait for human approval.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_id: { type: 'integer', minimum: 1, description: 'From najem_list_workflows.' },
        text: { type: 'string', maxLength: 20000, description: 'Input for this run, such as an invoice\'s text or the task\'s details.' },
        amount_aed: { type: 'number', minimum: 0, description: 'An amount in AED, checked against the workflow\'s approval limit.' },
      },
      required: ['workflow_id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'najem_workflow_runs',
    title: 'Read workflow results',
    description: 'The last 10 runs of one saved workflow, newest first, with their reports.',
    inputSchema: {
      type: 'object',
      properties: { workflow_id: { type: 'integer', minimum: 1 } },
      required: ['workflow_id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'najem_list_pending_approvals',
    title: 'Runs waiting for approval',
    description: 'Runs of the account\'s workflows that wait for approval because their amount is above the workflow\'s limit, newest first: approval_id, workflow, amount in AED, an Arabic and English summary, when it was asked and when it expires. Needs a key with approvals:read.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many to return; 20 by default.' },
        cursor: { type: 'integer', minimum: 1, description: 'next_cursor from the previous page.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'najem_approve_run',
    title: 'Approve a waiting run',
    description: 'Approves one run that waits for approval. Use only when the user has explicitly approved this exact request (show them the amount and summary first). It can be decided once; repeating the call with the same idempotency_key returns the same result. Needs a key with approvals:write.',
    inputSchema: {
      type: 'object',
      properties: {
        approval_id: { type: 'integer', minimum: 1, description: 'From najem_list_pending_approvals.' },
        idempotency_key: { type: 'string', minLength: 8, maxLength: 100, pattern: '^[A-Za-z0-9._:-]+$', description: 'A unique text for this decision, such as a UUID; reuse it only to retry the same call.' },
        note: { type: 'string', maxLength: 500, description: 'Optional note kept with the decision.' },
      },
      required: ['approval_id', 'idempotency_key'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'najem_reject_run',
    title: 'Reject a waiting run',
    description: 'Rejects one run that waits for approval; it is stopped for good and cannot be approved later. Use only when the user has explicitly asked to reject this exact request. Repeating the call with the same idempotency_key returns the same result. Needs a key with approvals:write.',
    inputSchema: {
      type: 'object',
      properties: {
        approval_id: { type: 'integer', minimum: 1, description: 'From najem_list_pending_approvals.' },
        idempotency_key: { type: 'string', minLength: 8, maxLength: 100, pattern: '^[A-Za-z0-9._:-]+$', description: 'A unique text for this decision, such as a UUID; reuse it only to retry the same call.' },
        reason: { type: 'string', maxLength: 500, description: 'Optional reason kept with the decision.' },
      },
      required: ['approval_id', 'idempotency_key'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'najem_list_agents',
    title: 'Find Najem agents',
    description: 'Searches Najem\'s 196 specialist agents by words (Arabic or English), such as "VAT" or "عقود".',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', maxLength: 200, description: 'Words to match; empty lists the first 25.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'najem_whoami',
    title: 'Which account',
    description: 'The Najem account this key belongs to.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
] as const;

const rpcError = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const rpcResult = (id: RpcRequest['id'], result: Json) => ({ jsonrpc: '2.0', id: id ?? null, result });

const whole = (value: unknown) => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : null);

function toolResult(outcome: Outcome): Json {
  if (!outcome.ok) return { content: [{ type: 'text', text: outcome.error }], isError: true };
  const data = outcome.data as Json;
  const text = typeof data.answer === 'string' ? data.answer : JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text }], structuredContent: data };
}

async function callTool(actor: Actor, name: unknown, args: Json): Promise<Json> {
  switch (name) {
    case 'najem_ask': {
      const question = typeof args.question === 'string' ? args.question.trim() : '';
      if (!question) return toolResult({ ok: false, status: 422, error: 'question is required.' });
      const depth = DEPTHS.includes(args.depth as (typeof DEPTHS)[number]) ? (args.depth as (typeof DEPTHS)[number]) : 'medium';
      return toolResult(await ask(actor, question, depth, args.private === true));
    }
    case 'najem_list_workflows':
      return toolResult(await listWorkflows(actor));
    case 'najem_run_workflow': {
      const id = whole(args.workflow_id);
      if (!id) return toolResult({ ok: false, status: 422, error: 'workflow_id must be a positive whole number.' });
      const input: { text?: string; amount_aed?: number } = {};
      if (typeof args.text === 'string') input.text = args.text.slice(0, 20000);
      if (typeof args.amount_aed === 'number' && args.amount_aed >= 0) input.amount_aed = args.amount_aed;
      return toolResult(await runWorkflow(actor, id, input));
    }
    case 'najem_workflow_runs': {
      const id = whole(args.workflow_id);
      if (!id) return toolResult({ ok: false, status: 422, error: 'workflow_id must be a positive whole number.' });
      return toolResult(await workflowRuns(actor, id));
    }
    case 'najem_list_pending_approvals': {
      const limit = whole(args.limit);
      const cursor = whole(args.cursor);
      return toolResult(await listApprovals(actor, { limit: limit ? Math.min(limit, 50) : undefined, cursor: cursor ?? undefined }));
    }
    case 'najem_approve_run':
    case 'najem_reject_run': {
      const id = whole(args.approval_id);
      if (!id) return toolResult({ ok: false, status: 422, error: 'approval_id must be a positive whole number.' });
      const key = typeof args.idempotency_key === 'string' ? args.idempotency_key.trim() : '';
      const text = name === 'najem_approve_run' ? args.note : args.reason;
      return toolResult(await decideApproval(actor, id, name === 'najem_approve_run' ? 'approve' : 'reject', {
        idempotency_key: key,
        note: typeof text === 'string' ? text : undefined,
      }));
    }
    case 'najem_list_agents':
      return toolResult(await listAgents(typeof args.query === 'string' ? args.query.slice(0, 200) : ''));
    case 'najem_whoami':
      return toolResult(me(actor));
    default:
      return { content: [{ type: 'text', text: `Unknown tool: ${String(name)}` }], isError: true };
  }
}

/** Answers one JSON-RPC message; null for notifications, which get no answer. */
export async function handleMessage(message: RpcRequest, actor: Actor): Promise<Json | null> {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return rpcError(message?.id, -32600, 'Invalid Request');
  }
  const isNotification = message.id === undefined;
  const params = (message.params ?? {}) as Json;
  if (isNotification) return null;

  switch (message.method) {
    case 'initialize': {
      const asked = String(params.protocolVersion ?? '');
      const protocolVersion = (SUPPORTED_VERSIONS as readonly string[]).includes(asked) ? asked : SUPPORTED_VERSIONS[0];
      return rpcResult(message.id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS });
    }
    case 'ping':
      return rpcResult(message.id, {});
    case 'tools/list':
      return rpcResult(message.id, { tools: TOOLS });
    case 'tools/call':
      return rpcResult(message.id, await callTool(actor, params.name, (params.arguments ?? {}) as Json));
    case 'resources/list':
      return rpcResult(message.id, { resources: [] });
    case 'prompts/list':
      return rpcResult(message.id, { prompts: [] });
    default:
      return rpcError(message.id, -32601, `Method not found: ${message.method}`);
  }
}

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, X-Najem-Key, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate',
  'Access-Control-Max-Age': '86400',
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...CORS, ...extra } });

/** The whole MCP endpoint, for a key from the header or from the address. */
export async function serveMcp(req: Request, key: string | null): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  // No server-to-client stream: Streamable HTTP lets the server answer GET with 405.
  if (req.method === 'GET') return json({ error: 'POST JSON-RPC messages to this address.' }, 405, { Allow: 'POST, OPTIONS' });
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const raw = await req.text();
  if (raw.length > 200_000) return json(rpcError(null, -32600, 'Request too large'), 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(rpcError(null, -32700, 'Parse error'), 400);
  }

  const resolved = await resolveKey(key);
  if (!isActor(resolved)) {
    const headers: Record<string, string> = resolved.status === 401 ? { 'WWW-Authenticate': 'Bearer realm="najem", error="invalid_token"' } : {};
    return json(rpcError(null, resolved.status === 429 ? -32000 : -32001, resolved.error), resolved.status, headers);
  }

  const messages = Array.isArray(body) ? (body as RpcRequest[]) : [body as RpcRequest];
  if (messages.length === 0 || messages.length > 20) return json(rpcError(null, -32600, 'Invalid Request'), 400);
  const answers = (await Promise.all(messages.map(message => handleMessage(message, resolved)))).filter((a): a is Json => a !== null);
  if (answers.length === 0) return new Response(null, { status: 202, headers: CORS });
  const version = req.headers.get('mcp-protocol-version');
  return json(Array.isArray(body) ? answers : answers[0], 200, version ? { 'Mcp-Protocol-Version': version } : {});
}
