import type { BackendResult } from '@/lib/api/client';
import { firstError } from '@/types/settings';

/** Turns a Laravel answer into the BFF's answer: the data, or one Arabic error line. */
export function forward<T>(result: BackendResult<T>): Response {
  if (result.ok) return Response.json(result.data, { status: result.status });
  const errors = (result.data as { errors?: Record<string, string[]> } | undefined)?.errors;
  return Response.json({ error: firstError(errors) ?? result.message }, { status: result.status });
}

/** A positive whole number from a route or query value, or null. */
export function wholeId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}
