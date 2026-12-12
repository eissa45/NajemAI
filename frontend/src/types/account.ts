export interface Plan {
  id: number;
  slug: string;
  name_ar: string;
  audience_ar: string;
  price_aed: number;
  features: string[];
  recommended: boolean;
  active: boolean;
}

export interface Account {
  phone: string | null;
  telegram: string | null;
  contact_email: string | null;
  memory_url: string | null;
  plan: Plan | null;
  paid_until: string | null;
  plan_active: boolean;
  requested_plan_id: number | null;
  payments_enabled: boolean;
  usage?: Usage;
}

/** What the account has used against its plan's limits; a null limit means no limit. */
export interface Usage {
  tier: string;
  tier_name: string;
  unlimited: boolean;
  workflows: { used: number; limit: number | null };
  invoices: { used: number; limit: number | null };
  seats?: { used: number; limit: number | null };
  /** Memory files kept by the team; a limit of 0 means the plan does not include them. */
  files?: { used: number; limit: number | null };
  /** The plan holder's name when the account works under someone else's plan. */
  team_owner?: string | null;
  legal: boolean;
  whatsapp: boolean;
}

export interface MemoryFiles {
  files: import('@/types/settings').MemoryFileRow[];
  used: number;
  limit: number | null;
}

export interface Team {
  seats: { used: number; limit: number };
  /** payroll: the holder gave this user the payroll task; payroll is otherwise the holder's alone. */
  members: { id: number; email: string; name: string | null; joined: boolean; accepted: boolean; covered: boolean; payroll: boolean }[];
  /** The team the account was invited to; it shares nothing until accepted. */
  member_of: { name: string; accepted: boolean; covered: boolean } | null;
}

export interface SavedWorkflow {
  id: number;
  name: string | null;
  prompt: string;
  engine: string;
  legal_context: boolean;
  threshold_aed: number;
  status: string;
  trigger: import('./automation').WorkflowTrigger;
  notify: import('./automation').WorkflowNotify;
  active: boolean;
  /** The webhook's credential; only set while the workflow is switched on. */
  webhook_token: string | null;
  next_run_at: string | null;
  last_run_at: string | null;
  agents: { id: string; name_ar: string; name_en?: string; skills?: string[] }[];
  created_at: string | null;
  updated_at: string | null;
}

export interface Paged<T> {
  data: T[];
  page: number;
  last_page: number;
  total: number;
}

export interface AccountRow {
  id: number;
  name: string;
  email: string;
  plan_id: number | null;
  plan_name: string | null;
  paid_until: string | null;
  requested_plan_id: number | null;
  requested_plan_name: string | null;
}

export interface PaymentRow {
  id: number;
  plan_id: number;
  plan_name: string;
  amount_fils: number;
  vat_fils: number;
  total_fils: number;
  intent_id: string | null;
  status: 'pending' | 'completed' | 'failed' | 'canceled';
  test: boolean;
  paid_from: string | null;
  paid_until: string | null;
  completed_at: string | null;
  user_name?: string;
  user_email?: string | null;
}

/** One contact channel's result from POST /api/account/channels/test. */
export interface ChannelTestRow {
  channel: 'email' | 'whatsapp' | 'telegram';
  /** sent: handed to the mail server; missing: nothing saved; unavailable: no sender yet; failed: refused. */
  status: 'sent' | 'missing' | 'unavailable' | 'failed';
  target: string | null;
  message: string;
}

export interface ChannelTestReport {
  channels: ChannelTestRow[];
}
