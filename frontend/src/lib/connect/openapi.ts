/** OpenAPI 3.1 description of the public API, for GPT actions, Gemini extensions, Zapier, Make and n8n. */
export function openApi(origin: string) {
  const run = {
    type: 'object',
    properties: {
      id: { type: 'integer' }, source: { type: 'string' }, status: { type: 'string', enum: ['completed', 'pending_approval', 'failed'] },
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
  const errors = { '401': error, '404': error, '422': error, '429': error };
  const ok = (schema: object) => ({ description: 'OK', content: { 'application/json': { schema } } });
  const workflowId = { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } };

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
