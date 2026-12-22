import { z } from 'zod';

/** Response of the public healthcheck `GET /api/v1/health` (no session required). */
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
