export interface Performance {
  generated_at: string;
  days: number;
  series: { day: string; chats: number; workflows: number; invoices: number }[];
  chat: {
    count: number;
    answered_by_model: number;
    avg_latency_ms: number;
    legal: number;
    masked: number;
    with_files: number;
    by_provider: Record<string, number>;
    by_depth: Record<string, number>;
    by_mode: Record<string, number>;
  };
  invoices: { count: number; posted: number; rejected: number; pending: number; posted_total: string; escalated: number };
  workflows: { count: number; legal: number; by_engine: Record<string, number> };
  top_agents: { id: string; name: string; company: string | null; count: number }[];
}

export const PROVIDER_AR: Record<string, string> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
  openrouter: 'OpenRouter',
  ollama: 'النموذج المحلي',
  extractive: 'من المصادر مباشرة',
};

export const PROVIDER_EN: Record<string, string> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
  openrouter: 'OpenRouter',
  ollama: 'Local model',
  extractive: 'Straight from sources',
};
