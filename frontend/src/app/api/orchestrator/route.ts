import { NextRequest } from 'next/server';
import { currentUser, userGuard } from '@/lib/admin/session';
import { z } from 'zod';
import { backendRequest } from '@/lib/api/client';
import { NAJEM_CATALOG } from '@/lib/agents/catalog';
import { buildDag } from '@/lib/agents/semanticRouter';
import type { WorkflowDag } from '@/types/automation';

export const runtime = 'nodejs';

const synthesizeInput = z.object({
  action: z.literal('synthesize').default('synthesize'),
  prompt: z.string().trim().min(3).max(4000),
  force_local_ollama: z.boolean().optional(),
  threshold_aed: z.number().int().min(0).max(100_000_000).optional(),
  agent_ids: z.array(z.string().regex(/^(FIN|LGL|OPS|MKT|RE)-\d{3}$/)).max(4).optional(),
  trigger: z.enum(['message', 'upload', 'daily', 'weekly', 'monthly']).optional(),
  notify: z.enum(['whatsapp', 'email', 'both']).optional(),
}).strict();

const input = synthesizeInput;

export async function POST(req: NextRequest) {
  const denied = await userGuard(req);
  if (denied) return denied;
  let body: z.infer<typeof input>;
  try {
    body = input.parse(await req.json());
  } catch {
    return Response.json({ error: 'يرجى كتابة وصف واضح لسير العمل.' }, { status: 422 });
  }

  const payload = {
    prompt: body.prompt,
    force_local_ollama: body.force_local_ollama ?? false,
    threshold_aed: body.threshold_aed,
    agent_ids: body.agent_ids,
    trigger: body.trigger,
    notify: body.notify,
    user_id: (await currentUser())?.id,
  };
  const result = await backendRequest<WorkflowDag>('orchestrator/synthesize', { method: 'POST', body: payload });

  if (result.ok) return Response.json({ ...result.data, source: 'server' });
  if (result.reachable) return Response.json({ error: result.message }, { status: result.status });

  // Backend down: give the same DAG from the shared catalog, clearly marked as a local preview.
  return Response.json(buildDag(body.prompt, NAJEM_CATALOG, {
    forceLocal: payload.force_local_ollama,
    thresholdAed: body.threshold_aed,
    pinned: body.agent_ids,
  }));
}
