import type { CompanyId } from '../../types/automation';

/** One colour per Najem company, used for dots, labels and the hero sky. */
export const COMPANY_TEXT: Record<CompanyId, string> = {
  finance: 'text-company-finance',
  legal: 'text-company-legal',
  operations: 'text-company-operations',
  marketing: 'text-company-marketing',
  real_estate: 'text-company-real_estate',
};

export const COMPANY_DOT: Record<CompanyId, string> = {
  finance: 'bg-company-finance',
  legal: 'bg-company-legal',
  operations: 'bg-company-operations',
  marketing: 'bg-company-marketing',
  real_estate: 'bg-company-real_estate',
};

export const COMPANY_HEX: Record<CompanyId, string> = {
  finance: '#E0C48E',
  legal: '#C4A6FF',
  operations: '#8FB8FF',
  marketing: '#F29CC4',
  real_estate: '#7ED6C0',
};

/** Literal class names so Tailwind keeps them: text-company-finance text-company-legal text-company-operations text-company-marketing text-company-real_estate bg-company-finance bg-company-legal bg-company-operations bg-company-marketing bg-company-real_estate */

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

/** The same short names in English, for the English home page. */
export const COMPANY_SHORT_EN: Record<CompanyId, string> = {
  finance: 'Finance',
  legal: 'Legal',
  operations: 'Operations & HR',
  marketing: 'Marketing',
  real_estate: 'Real Estate',
};
