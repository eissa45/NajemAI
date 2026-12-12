import { z } from 'zod';

/** An employee as the page sends it; every field optional on an edit. */
export const employeeInput = z.object({
  name: z.string().trim().min(1).max(120),
  person_id: z.string().max(40),
  routing_code: z.string().max(12),
  account: z.string().max(40),
  basic: z.number().min(0).max(10_000_000),
  allowances: z.number().min(0).max(10_000_000).nullable(),
  active: z.boolean(),
}).partial().strict();
