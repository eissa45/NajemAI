/**
 * Prompt → agents → six-stage DAG, in the browser.
 *
 * Mirrors backend/app/Services/AgentCatalogService.php (normalize,
 * select) and WorkflowSynthesizer.php (the DAG). The server result is the one
 * that is stored and run; this gives an instant preview and a fallback when
 * the API cannot be reached. Change both sides together.
 */
import type { AgentCatalog, DagStage, Engine, SelectedAgent, StageKey, WorkflowDag } from '../../types/automation';

/** Folds the Arabic letter forms people type interchangeably, like the PHP side. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

export function detectLegalContext(prompt: string, catalog: AgentCatalog): string[] {
  const text = normalize(prompt);
  return catalog.routing.legal_keywords.filter(keyword => text.includes(normalize(keyword)));
}

/** Scores every agent and returns the best 1 to 4; pinned agents come first. */
export function selectAgents(prompt: string, catalog: AgentCatalog, pinned: string[] = []): SelectedAgent[] {
  const text = normalize(prompt);
  const legal = detectLegalContext(prompt, catalog).length > 0;
  const max = catalog.routing.max_agents;
  const strip = ({ keywords: _keywords, ...agent }: AgentCatalog['agents'][number]) => agent;

  const scored = catalog.agents
    .map((agent, index) => {
      const matched = agent.keywords.filter(keyword => text.includes(normalize(keyword)));
      const score = 3 * matched.length + (legal && agent.company === 'legal' ? 1 : 0);
      return { agent: { ...strip(agent), score, matched }, index };
    })
    .filter(row => row.agent.matched.length > 0)
    .sort((a, b) => b.agent.score - a.agent.score || a.index - b.index);

  const chosen = new Map<string, SelectedAgent>();
  for (const id of Array.from(new Set(pinned)).slice(0, max)) {
    const agent = catalog.agents.find(a => a.id === id);
    if (agent) chosen.set(id, { ...strip(agent), score: 0, matched: [], pinned: true });
  }
  for (const row of scored) {
    if (chosen.size >= max) break;
    if (!chosen.has(row.agent.id)) chosen.set(row.agent.id, row.agent);
  }
  if (chosen.size === 0) {
    const fallback = catalog.agents.find(a => a.id === catalog.routing.fallback_agent)!;
    chosen.set(fallback.id, { ...strip(fallback), score: 0, matched: [] });
  }
  return Array.from(chosen.values());
}

export const STAGE_ORDER: StageKey[] = ['trigger', 'privacy_guard', 'agent_core', 'decision_gate', 'system_sync', 'notification'];

export function buildDag(
  prompt: string,
  catalog: AgentCatalog,
  options: { forceLocal?: boolean; thresholdAed?: number; pinned?: string[] } = {},
): WorkflowDag {
  const threshold = options.thresholdAed ?? catalog.routing.threshold_aed;
  const legalKeywords = detectLegalContext(prompt, catalog);
  const agents = selectAgents(prompt, catalog, options.pinned);
  const local = Boolean(options.forceLocal) || legalKeywords.length > 0;

  const engine: Engine = local
    // Legal work is grounded in the organisation's memory (the server's default legal route).
    ? { mode: 'ollama_local', model: 'org-memory', badge_ar: 'قانوني · ذاكرة المنشأة', reason: options.forceLocal ? 'forced' : 'legal_context' }
    : { mode: 'cloud', model: null, badge_ar: 'سحابي', reason: 'default' };

  const stages: DagStage[] = [
    { order: 1, key: 'trigger', title_ar: 'المشغّل', title_en: 'Trigger', detail_ar: 'رفع ملف أو استدعاء Webhook', config: { sources: ['upload', 'webhook'] } },
    { order: 2, key: 'privacy_guard', title_ar: 'حارس الخصوصية', title_en: 'Privacy Guard', detail_ar: 'إخفاء رقم الهوية الإماراتية والآيبان قبل أي معالجة', config: { mask: ['emirates_id', 'uae_iban'] } },
    { order: 3, key: 'agent_core', title_ar: 'نواة الوكلاء', title_en: 'Agent Core', detail_ar: `${agents.length} وكيل متخصص`, config: { engine: engine.mode, model: engine.model, agents: agents.map(a => a.id) } },
    { order: 4, key: 'decision_gate', title_ar: 'بوابة القرار', title_en: 'Decision Gate', detail_ar: threshold === 0 ? 'بدون سقف: اعتماد تلقائي لكل المبالغ' : `حتى ${threshold.toLocaleString('en-US')} درهم اعتماد تلقائي، وما فوقها تصعيد واتساب للإدارة`, config: { threshold_aed: threshold, at_or_below: 'AUTO_PASS', above: 'ESCALATE_WHATSAPP' } },
    { order: 5, key: 'system_sync', title_ar: 'مزامنة الأنظمة', title_en: 'System Sync', detail_ar: 'ترحيل قيود متوازنة إلى دفتر الأستاذ', config: { target: 'ledger' } },
    { order: 6, key: 'notification', title_ar: 'الإشعار', title_en: 'Notification', detail_ar: 'قنواتك المربوطة: البريد وواتساب وعنوان Webhook، ولوحة المتابعة', config: { channels: ['email', 'whatsapp', 'webhook', 'dashboard'] } },
  ];

  return {
    source: 'local',
    legal_context: legalKeywords.length > 0,
    legal_keywords: legalKeywords,
    engine,
    agents,
    threshold_aed: threshold,
    stages,
    edges: STAGE_ORDER.slice(1).map((key, i) => [STAGE_ORDER[i], key]),
  };
}
