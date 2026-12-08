export const PROVIDER_IDS = ['anthropic', 'openai', 'gemini', 'openrouter'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ProviderKeyStatus = {
  provider: ProviderId;
  label: string;
  /** admin: set in the admin panel; env: from the server's settings file; none: no key. */
  source: 'admin' | 'env' | 'none';
  last4: string | null;
  updated_by: string | null;
  updated_at: string | null;
};
