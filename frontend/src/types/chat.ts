export const CHAT_MODES = ['chat', 'slides', 'documents', 'search'] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export const CHAT_MODE_AR: Record<ChatMode, string> = {
  chat: 'نجم بوت',
  slides: 'الشرائح',
  documents: 'المستندات',
  search: 'البحث',
};

export const CHAT_MODE_HINT: Record<ChatMode, string> = {
  chat: 'اسأل عن أي شيء في عملك',
  slides: 'صف العرض الذي تريده، ونجم يكتب شرائحه وملاحظات المتحدث',
  documents: 'اطلب عقداً أو خطاباً أو سياسة، ونجم يكتب مسودة جاهزة',
  search: 'ابحث في ملفات منشأتك ومرفقاتك، مع ذكر المصدر',
};

export const CHAT_MODE_EN: Record<ChatMode, string> = {
  chat: 'Najem Bot',
  slides: 'Slides',
  documents: 'Documents',
  search: 'Search',
};

export const CHAT_MODE_HINT_EN: Record<ChatMode, string> = {
  chat: 'Ask anything about your business',
  slides: 'Describe the presentation you need, and Najem writes the slides and speaker notes',
  documents: 'Ask for a contract, letter or policy, and Najem writes a ready draft',
  search: "Search your company's files and attachments, with sources",
};

/** A mode's name in the page's language. */
export function chatModeLabel(mode: ChatMode, locale: string): string {
  return locale === 'en' ? CHAT_MODE_EN[mode] : CHAT_MODE_AR[mode];
}

/** A mode's one-line hint in the page's language. */
export function chatModeHint(mode: ChatMode, locale: string): string {
  return locale === 'en' ? CHAT_MODE_HINT_EN[mode] : CHAT_MODE_HINT[mode];
}

export const DEPTHS = ['low', 'medium', 'high', 'max'] as const;
export type Depth = (typeof DEPTHS)[number];

export const DEPTH_AR: Record<Depth, string> = { low: 'قليل', medium: 'متوسط', high: 'قوي', max: 'قوي جداً' };

export const DEPTH_HINT: Record<Depth, string> = {
  low: 'أسرع إجابة، وكيل واحد',
  medium: 'وكيلان وبعض ملفاتك',
  high: 'ثلاثة وكلاء وبحث أوسع',
  max: 'أربعة وكلاء وأعمق تفكير',
};

export const DEPTH_EN: Record<Depth, string> = { low: 'Light', medium: 'Medium', high: 'Deep', max: 'Very deep' };

export const DEPTH_HINT_EN: Record<Depth, string> = {
  low: 'Fastest answer, one agent',
  medium: 'Two agents and some of your files',
  high: 'Three agents and a wider search',
  max: 'Four agents and the deepest thinking',
};

/** A search level's name in the page's language. */
export function depthLabel(depth: Depth, locale: string): string {
  return locale === 'en' ? DEPTH_EN[depth] : DEPTH_AR[depth];
}

/** A search level's one-line hint in the page's language. */
export function depthHint(depth: Depth, locale: string): string {
  return locale === 'en' ? DEPTH_HINT_EN[depth] : DEPTH_HINT[depth];
}

export const CHAT_PROVIDERS = ['auto', 'anthropic', 'openai', 'gemini', 'openrouter'] as const;
export type ChatProvider = (typeof CHAT_PROVIDERS)[number];

/** PDF is read by the Next.js server; the rest by Laravel. */
export const ATTACHMENT_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'csv', 'md'];
export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 5;

export interface Attachment {
  name: string;
  text: string;
  chars: number;
  truncated: boolean;
}

/** «نجم بوت»: official UAE government sources. «محادثة جديدة»: every active model, merged. */
export const CHAT_ASSISTANTS = ['gov', 'all'] as const;
export type ChatAssistant = (typeof CHAT_ASSISTANTS)[number];

export interface ChatReply {
  answer: string;
  provider: string;
  provider_label: string;
  model: string | null;
  depth: Depth;
  mode: ChatMode;
  legal_context: boolean;
  masked: boolean;
  /** The user marked the question «حساس»: only Najem's own server answered it. */
  private?: boolean;
  agents: { id: string; name: string; company: string | null }[];
  /** An official government page has its address. */
  sources: { name: string; excerpt: string; url?: string }[];
  assistant?: ChatAssistant;
  /** The models that wrote this answer (several in «all models»). */
  models?: string[];
  /** Najem's tools the model ran for this answer. */
  tools?: { name: string; label_ar: string; label_en: string; ok: boolean }[];
  latency_ms: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  files?: string[];
  meta?: Omit<ChatReply, 'answer'>;
}

export interface Conversation {
  id: string;
  title: string;
  mode: ChatMode;
  /** Older conversations have none: they were Najem Bot's. */
  assistant?: ChatAssistant;
  updated: number;
  messages: ChatMessage[];
}
