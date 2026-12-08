import { backendRequest } from '@/lib/api/client';
import type { Account, Plan } from '@/types/account';

/** Server-side: the plans on sale (empty when the server cannot be reached). */
export async function activePlans(): Promise<Plan[]> {
  const result = await backendRequest<{ plans: Plan[] }>('plans');
  return result.ok ? result.data.plans : [];
}

/** Server-side: an account's contact channels and plan. */
export async function accountOf(userId: number): Promise<Account | null> {
  const result = await backendRequest<Account>(`account?user_id=${userId}`);
  return result.ok ? result.data : null;
}
