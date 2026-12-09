import type { CompanyId } from '@/types/automation';

export const INVOICE_STATUSES = ['posted', 'pending_approval', 'rejected'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_STATUS_AR: Record<InvoiceStatus, string> = {
  posted: 'مرحّلة',
  pending_approval: 'بانتظار الاعتماد',
  rejected: 'مرفوضة',
};

/** Status labels in both languages; pick with the page's locale. */
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, { ar: string; en: string }> = {
  posted: { ar: INVOICE_STATUS_AR.posted, en: 'Posted' },
  pending_approval: { ar: INVOICE_STATUS_AR.pending_approval, en: 'Awaiting approval' },
  rejected: { ar: INVOICE_STATUS_AR.rejected, en: 'Rejected' },
};

export interface AdminInvoice {
  reference: string;
  supplier_name: string;
  supplier_trn: string;
  invoice_number: string;
  invoice_date: string | null;
  grand_total: string;
  vat_total: string;
  threshold_aed: number;
  decision: string;
  status: InvoiceStatus;
  escalation_status: 'sent' | 'not_configured' | 'failed' | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string | null;
}

export interface AdminInvoiceDetail extends AdminInvoice {
  po_reference: string | null;
  notes: string | null;
  ledger_entries: { code: string; name_ar: string; debit: string; credit: string }[];
  lines: { position: number; description: string; quantity: string; unit_price: string; taxable: boolean; total: string }[];
}

export interface AdminWorkflow {
  id: number;
  prompt: string;
  engine: string;
  engine_model: string | null;
  legal_context: boolean;
  agents: { id: string; name_ar: string }[];
  status: string;
  created_at: string | null;
}

export interface AdminPage<T> {
  data: T[];
  page: number;
  last_page: number;
  total: number;
}

export interface AdminOverview {
  generated_at: string;
  invoices: {
    count: number;
    by_status: Record<InvoiceStatus, { count: number; total: string }>;
    escalations: { sent: number; not_configured: number; failed: number };
    pending: AdminInvoice[];
    recent: AdminInvoice[];
  };
  workflows: {
    count: number;
    by_engine: Record<string, number>;
    legal: number;
    recent: AdminWorkflow[];
    top_agents: { id: string; name_ar: string; company: CompanyId | null; count: number }[];
  };
  system: {
    catalog_agents: number;
    approval_threshold_aed: number;
    whatsapp_configured: boolean;
    ollama: { daemon: boolean; model: boolean; model_name: string };
  };
}
