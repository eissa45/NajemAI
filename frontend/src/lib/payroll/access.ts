import { backendRequest } from '@/lib/api/client';

/**
 * Whether the signed-in account may see payroll. Payroll is the plan holder's; a team member
 * sees it only when the holder gave them the payroll task. The backend decides (and refuses
 * every payroll route on its own); this only hides the menu button and the page. Anything but a
 * clear yes, an unreachable backend included, hides them.
 */
export async function payrollAllowed(user: { id: number; role?: string | null }): Promise<boolean> {
  if (user.role === 'admin') return false;
  const result = await backendRequest<{ allowed?: unknown }>(`account/payroll/access?user_id=${user.id}`, { timeoutMs: 5000 });
  return result.ok && result.data?.allowed === true;
}
