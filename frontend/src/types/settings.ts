export const LINK_KINDS = ['google_drive', 'onedrive', 'sharepoint', 'dropbox', 'shared_folder'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export const LINK_KIND_AR: Record<LinkKind, string> = {
  google_drive: 'Google Drive',
  onedrive: 'OneDrive',
  sharepoint: 'SharePoint',
  dropbox: 'Dropbox',
  shared_folder: 'مجلد مشترك',
};

export const LINK_PLACEHOLDER: Record<LinkKind, string> = {
  google_drive: 'https://drive.google.com/drive/folders/…',
  onedrive: 'https://onedrive.live.com/… أو https://company-my.sharepoint.com/…',
  sharepoint: 'https://company.sharepoint.com/sites/…',
  dropbox: 'https://www.dropbox.com/…',
  shared_folder: '\\\\server\\folder أو https://…',
};

export const EMIRATES_AR: Record<string, string> = {
  abu_dhabi: 'أبوظبي',
  dubai: 'دبي',
  sharjah: 'الشارقة',
  ajman: 'عجمان',
  umm_al_quwain: 'أم القيوين',
  ras_al_khaimah: 'رأس الخيمة',
  fujairah: 'الفجيرة',
};

// English beside the Arabic tables above; same keys and order.
export const LINK_KIND_EN: Record<LinkKind, string> = { ...LINK_KIND_AR, shared_folder: 'Shared folder' };

export const LINK_PLACEHOLDER_EN: Record<LinkKind, string> = {
  ...LINK_PLACEHOLDER,
  onedrive: 'https://onedrive.live.com/… or https://company-my.sharepoint.com/…',
  shared_folder: '\\\\server\\folder or https://…',
};

export const EMIRATES_EN: Record<string, string> = {
  abu_dhabi: 'Abu Dhabi',
  dubai: 'Dubai',
  sharjah: 'Sharjah',
  ajman: 'Ajman',
  umm_al_quwain: 'Umm Al Quwain',
  ras_al_khaimah: 'Ras Al Khaimah',
  fujairah: 'Fujairah',
};

export const MEMORY_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'csv', 'md'];
export const MEMORY_MAX_BYTES = 20 * 1024 * 1024;

export interface SettingsLink {
  kind: LinkKind;
  label: string;
  url: string;
}

export interface MemoryFileRow {
  id: number;
  name: string;
  extension: string;
  size: number;
  /** False for a PDF with no readable text: kept, but memory search cannot read it. */
  searchable?: boolean;
  created_at: string | null;
}

export interface OrganizationSettings {
  organization_name: string | null;
  contact_name: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  emirate: string | null;
  trade_license: string | null;
  trn: string | null;
  links: SettingsLink[];
  files: MemoryFileRow[];
  limits: { max_files: number; max_file_mb: number; extensions: string[] };
  updated_at: string | null;
}

/** The first message of a Laravel validation error bag. */
export function firstError(errors: Record<string, string[]> | undefined | null): string | null {
  if (!errors) return null;
  for (const list of Object.values(errors)) if (list?.[0]) return list[0];
  return null;
}
