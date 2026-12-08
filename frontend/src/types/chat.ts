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

export const DEPTHS = ['low', 'medium', 'high', 'max'] as const;
export type Depth = (typeof DEPTHS)[number];

export const DEPTH_AR: Record<Depth, string> = { low: 'قليل', medium: 'متوسط', high: 'قوي', max: 'قوي جداً' };

export const DEPTH_HINT: Record<Depth, string> = {
  low: 'أسرع إجابة، وكيل واحد',
  medium: 'وكيلان وبعض ملفاتك',
  high: 'ثلاثة وكلاء وبحث أوسع',
  max: 'أربعة وكلاء وأعمق تفكير',
};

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

export interface ChatReply {
  answer: string;
  provider: string;
  provider_label: string;
  model: string | null;
  depth: Depth;
  mode: ChatMode;
  legal_context: boolean;
  masked: boolean;
  agents: { id: string; name: string; company: string | null }[];
  sources: { name: string; excerpt: string }[];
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
  updated: number;
  messages: ChatMessage[];
}
