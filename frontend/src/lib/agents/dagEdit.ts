import type { StageKey, WorkflowDag } from '@/types/automation';

/**
 * Stages the user cannot take out of a workflow: the trigger starts it, the agent core does the
 * work, and the privacy guard and decision gate are enforced by the server whatever the page shows.
 */
export const LOCKED_STAGES: readonly StageKey[] = ['trigger', 'privacy_guard', 'agent_core', 'decision_gate'];

export const isLockedStage = (key: StageKey) => LOCKED_STAGES.includes(key);

/**
 * The workflow as the user edited it: removed optional stages and agents are dropped, the
 * remaining stages are renumbered and chained in order. At least one agent always stays.
 */
export function editDag(dag: WorkflowDag, removedStages: readonly StageKey[], removedAgents: readonly string[]): WorkflowDag {
  const stages = dag.stages
    .filter(stage => isLockedStage(stage.key) || !removedStages.includes(stage.key))
    .map((stage, index) => ({ ...stage, order: index + 1 }));
  const kept = dag.agents.filter(agent => !removedAgents.includes(agent.id));
  const agents = kept.length ? kept : dag.agents.slice(0, 1);
  const edges = stages.slice(1).map((stage, index) => [stages[index].key, stage.key] as [StageKey, StageKey]);
  return { ...dag, stages, agents, edges };
}
