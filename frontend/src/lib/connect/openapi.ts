/** OpenAPI 3.1 description of the public API, for GPT actions, Gemini extensions, Zapier, Make and n8n. */
export function openApi(origin: string) {
  const run = {
    type: 'object',
    properties: {
      id: { type: 'integer' }, source: { type: 'string' }, status: { type: 'string', enum: ['completed', 'pending_approval', 'approved', 'rejected', 'failed'] },
      decision: { type: ['string', 'null'] }, amount_aed: { type: ['number', 'null'] }, output: { type: ['string', 'null'] }, created_at: { type: ['string', 'null'] },
    },
  };
  const workflow = {
    type: 'object',
    properties: {
      id: { type: 'integer' }, name: { type: 'string' }, status: { type: 'string' }, trigger: { type: 'string' }, notify: { type: 'string' },
      active: { type: 'boolean' }, next_run_at: { type: ['string', 'null'] }, last_run_at: { type: ['string', 'null'] }, agents: { type: 'array', items: { type: 'string' } },
    },
  };
  const error = { description: 'Error', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' } } } } } };
  const errors = { '401': error, '403': error, '404': error, '422': error, '429': error };
  const ok = (schema: object) => ({ description: 'OK', content: { 'application/json': { schema } } });
  const workflowId = { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } };
  const approval = {
    type: 'object',
    properties: {
      approval_id: { type: 'integer' }, run_id: { type: 'integer' }, workflow_id: { type: 'integer' }, workflow_name: { type: 'string' },
      amount_aed: { type: ['number', 'null'] }, currency: { type: 'string' }, limit_aed: { type: 'integer' },
      summary_ar: { type: 'string' }, summary_en: { type: 'string' }, requested_at: { type: ['string', 'null'] }, expires_at: { type: ['string', 'null'] },
      status: { type: 'string', enum: ['pending', 'approved', 'rejected'] }, decided_at: { type: ['string', 'null'] }, note: { type: ['string', 'null'] },
    },
  };
  const approvalId = { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 }, description: 'approval_id from GET /approvals.' };
  const idempotencyKey = { type: 'string', minLength: 8, maxLength: 100, pattern: '^[A-Za-z0-9._:-]+$', description: 'Unique per decision; reuse only to retry the same call.' };
  const decided = { '200': ok({ type: 'object', properties: { approval, replayed: { type: 'boolean' } } }), '409': error, ...errors };

  return {
    openapi: '3.1.0',
    info: {
      title: 'Najem AI API',
      version: '1.0.0',
      description: 'Ask Najem\'s UAE specialist agents and run your saved workflows. Create a key in Najem → Settings → Connect Najem, and send it as Authorization: Bearer nj_…',
    },
    servers: [{ url: `${origin}/api/public/v1` }],
    security: [{ najemKey: [] }],
    components: { securitySchemes: { najemKey: { type: 'http', scheme: 'bearer', description: 'A personal Najem key (nj_…).' } } },
    paths: {
      '/me': { get: { operationId: 'whoAmI', summary: 'The account this key belongs to', responses: { '200': ok({ type: 'object', properties: { name: { type: 'string' }, role: { type: 'string' } } }), ...errors } } },
      '/ask': {
        post: {
          operationId: 'askNajem',
          summary: 'Ask Najem a question (UAE tax, HR, contracts, real estate, marketing, operations)',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['question'], properties: { question: { type: 'string', maxLength: 20000 }, depth: { type: 'string', enum: ['low', 'medium', 'high'] }, private: { type: 'boolean', description: "true keeps the question on Najem's own server; no cloud model sees it." } } } } } },
          responses: { '200': ok({ type: 'object', properties: { answer: { type: 'string' }, agents: { type: 'array', items: { type: 'string' } }, sources: { type: 'array', items: { type: 'string' } }, legal_context: { type: 'boolean' } } }), ...errors },
        },
      },
      '/workflows': { get: { operationId: 'listWorkflows', summary: 'Your saved workflows', responses: { '200': ok({ type: 'object', properties: { total: { type: 'integer' }, workflows: { type: 'array', items: workflow } } }), ...errors } } },
      '/workflows/{id}/run': {
        post: {
          operationId: 'runWorkflow',
          summary: 'Run a saved workflow now and get its report',
          parameters: [workflowId],
          requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { text: { type: 'string', maxLength: 20000 }, amount_aed: { type: 'number', minimum: 0 } } } } } },
          responses: { '201': ok({ type: 'object', properties: { run, workflow } }), ...errors },
        },
      },
      '/workflows/{id}/runs': { get: { operationId: 'listWorkflowRuns', summary: 'The workflow\'s last 10 runs', parameters: [workflowId], responses: { '200': ok({ type: 'object', properties: { runs: { type: 'array', items: run } } }), ...errors } } },
      '/approvals': {
        get: {
          operationId: 'listPendingApprovals',
          summary: 'Runs waiting for approval (amount above the workflow\'s limit). Needs a key with approvals:read.',
          parameters: [
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50 } },
            { name: 'cursor', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
          ],
          responses: { '200': ok({ type: 'object', properties: { approvals: { type: 'array', items: approval }, next_cursor: { type: ['integer', 'null'] } } }), ...errors },
        },
      },
      '/approvals/{id}/approve': {
        post: {
          operationId: 'approveRun',
          summary: 'Approve a waiting run, once. Only on the user\'s explicit approval. Needs approvals:write.',
          parameters: [approvalId],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['idempotency_key'], properties: { idempotency_key: idempotencyKey, note: { type: 'string', maxLength: 500 } } } } } },
          responses: decided,
        },
      },
      '/approvals/{id}/reject': {
        post: {
          operationId: 'rejectRun',
          summary: 'Reject a waiting run; it stops for good. Only on the user\'s explicit request. Needs approvals:write.',
          parameters: [approvalId],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['idempotency_key'], properties: { idempotency_key: idempotencyKey, reason: { type: 'string', maxLength: 500 } } } } } },
          responses: decided,
        },
      },
      '/agents': {
        get: {
          operationId: 'findAgents',
          summary: 'Search Najem\'s specialist agents',
          parameters: [{ name: 'q', in: 'query', required: false, schema: { type: 'string' } }],
          responses: { '200': ok({ type: 'object', properties: { total: { type: 'integer' }, matched: { type: 'integer' }, agents: { type: 'array', items: { type: 'object' } } } }), ...errors },
        },
      },
    },
  };
}
