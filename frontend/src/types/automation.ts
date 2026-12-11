/** Shared types for the Najem orchestrator and invoice audit (mirrors /api/v1 in backend/). */

export type CompanyId = 'finance' | 'legal' | 'operations' | 'marketing' | 'real_estate';
export type EngineMode = 'cloud' | 'ollama_local';
export type Decision = 'AUTO_PASS' | 'ESCALATE_WHATSAPP';
export type StageKey = 'trigger' | 'privacy_guard' | 'agent_core' | 'decision_gate' | 'system_sync' | 'notification';

export interface Company {
  id: CompanyId;
  domain: string;
  name_ar: string;
  name_en: string;
  agent_count: number;
}

export interface Agent {
  id: string;
  company: CompanyId;
  domain: string;
  name_ar: string;
  name_en: string;
  keywords: string[];
  engine: EngineMode;
  /** Skill ids from AgentCatalog.skills; the core skill applies to every agent on top of these. */
  skills: string[];
}

/** A skill: an instruction the model follows when an agent that holds it takes part. */
export interface Skill {
  id: string;
  name_ar: string;
  name_en: string;
  guide_ar: string;
}

export interface RoutingRules {
  legal_keywords: string[];
  threshold_aed: number;
  vat_rate_percent: number;
  max_agents: number;
  fallback_agent: string;
  core_skill: string;
}

export interface AgentCatalog {
  version: string;
  companies: Company[];
  routing: RoutingRules;
  skills: Skill[];
  agents: Agent[];
}

export interface SelectedAgent extends Omit<Agent, 'keywords'> {
  score: number;
  matched: string[];
  pinned?: boolean;
}

export interface Engine {
  mode: EngineMode;
  model: string | null;
  badge_ar: string;
  reason: 'forced' | 'legal_context' | 'default';
}

export interface DagStage {
  order: number;
  key: StageKey;
  title_ar: string;
  title_en: string;
  detail_ar: string;
  config: Record<string, unknown>;
}

export interface WorkflowDag {
  workflow_id?: number;
  /** "server" when Laravel produced it, "local" for the in-browser preview. */
  source?: 'server' | 'local';
  prompt_masked?: string;
  legal_context: boolean;
  legal_keywords: string[];
  engine: Engine;
  agents: SelectedAgent[];
  threshold_aed: number;
  stages: DagStage[];
  edges: [StageKey, StageKey][];
}

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit_price: number;
  taxable: boolean;
}

export interface InvoiceHeader {
  supplier_name: string;
  supplier_trn: string;
  invoice_number: string;
  invoice_date: string;
  po_reference: string;
  notes?: string;
}

export interface CalculatedLine extends InvoiceLine {
  net: number;
  vat: number;
  total: number;
}

export interface InvoiceTotals {
  currency: 'AED';
  vat_rate_percent: number;
  lines: CalculatedLine[];
  subtotal: number;
  vat_total: number;
  grand_total: number;
  subtotal_fils: number;
  vat_total_fils: number;
  grand_total_fils: number;
  threshold_aed: number;
  decision: Decision;
}

type MoneyFields<T, K extends keyof T> = Omit<T, K> & { [P in K]: string };

/** As Laravel sends it: amounts and quantities are exact decimal strings ("9523.81"). */
export interface InvoiceTotalsWire extends MoneyFields<Omit<InvoiceTotals, 'lines'>, 'subtotal' | 'vat_total' | 'grand_total'> {
  lines: MoneyFields<CalculatedLine, 'quantity' | 'unit_price' | 'net' | 'vat' | 'total'>[];
}

export interface LedgerEntry {
  code: string;
  name_ar: string;
  debit: number;
  credit: number;
}

export interface PostLedgerResult {
  reference: string;
  status: 'posted' | 'pending_approval';
  decision: Decision;
  escalation_status: 'sent' | 'not_configured' | 'failed' | null;
  totals: InvoiceTotals;
  ledger_entries: LedgerEntry[];
}

export interface PostLedgerResultWire extends Omit<PostLedgerResult, 'totals' | 'ledger_entries'> {
  totals: InvoiceTotalsWire;
  ledger_entries: MoneyFields<LedgerEntry, 'debit' | 'credit'>[];
}

export type WorkflowTrigger = 'message' | 'upload' | 'daily' | 'weekly' | 'monthly';
export type WorkflowNotify = 'whatsapp' | 'email' | 'both';
export type RunStatus = 'completed' | 'pending_approval' | 'approved' | 'rejected' | 'failed';
export type ChannelStatus = 'sent' | 'not_configured' | 'missing' | 'failed' | 'not_in_plan';

/** One run of a saved workflow (GET /api/workflows/{id}/runs). */
export interface WorkflowRun {
  id: number;
  source: 'manual' | 'webhook' | 'schedule';
  status: RunStatus;
  decision: Decision | null;
  amount_aed: string | null;
  provider: string | null;
  output: string | null;
  skills: string[];
  notified: Partial<Record<'email' | 'whatsapp' | 'approver', ChannelStatus>>;
  latency_ms: number;
  created_at: string;
}

/** Where a sent invoice stands. «withdrawn»: taken back by its sender to edit and send again. */
export type SentInvoiceStatus = 'posted' | 'pending_approval' | 'rejected' | 'withdrawn';

/** One row of «الفواتير المرسلة»: the account's own invoice as the server stored it (masked). */
export interface SentInvoice {
  reference: string;
  status: SentInvoiceStatus;
  decision: Decision;
  escalation_status: 'sent' | 'not_configured' | 'failed' | null;
  decision_note: string | null;
  supplier_name: string;
  supplier_trn: string;
  invoice_number: string;
  invoice_date: string | null;
  po_reference: string | null;
  notes: string | null;
  subtotal: string;
  vat_total: string;
  grand_total: string;
  lines: { description: string; quantity: number; unit_price: number; taxable: boolean }[];
  /** The copy in the account's Zoho Books: null when the account is not linked. */
  zoho_status?: 'pushed' | 'failed' | 'removed' | null;
  zoho_error?: string | null;
  sent_at: string | null;
  updated_at: string | null;
}
