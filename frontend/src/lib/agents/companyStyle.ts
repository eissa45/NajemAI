import type { CompanyId } from '../../types/automation';

/** One colour per Najem company, used for dots, labels and the hero sky. */
export const COMPANY_TEXT: Record<CompanyId, string> = {
  finance: 'text-najem-cyan',
  legal: 'text-gold',
  operations: 'text-iris',
  marketing: 'text-rose-300',
  real_estate: 'text-emerald-300',
};

export const COMPANY_DOT: Record<CompanyId, string> = {
  finance: 'bg-najem-cyan',
  legal: 'bg-gold',
  operations: 'bg-iris',
  marketing: 'bg-rose-300',
  real_estate: 'bg-emerald-300',
};

export const COMPANY_HEX: Record<CompanyId, string> = {
  finance: '#15BEDD',
  legal: '#D4B26A',
  operations: '#9AA8FF',
  marketing: '#FDA4AF',
  real_estate: '#6EE7B7',
};

/** Short Arabic names, as people say them. */
export const COMPANY_SHORT: Record<CompanyId, string> = {
  finance: 'المالية والمحاسبة',
  legal: 'القانونية والامتثال',
  operations: 'العمليات والموارد البشرية',
  marketing: 'التسويق والإعلان',
  real_estate: 'العقارات وإدارة الأملاك',
};

/** Order of the companies everywhere they are listed. */
export const COMPANY_ORDER: CompanyId[] = ['finance', 'legal', 'operations', 'marketing', 'real_estate'];
