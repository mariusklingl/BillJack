import {
  createTaxStatusPeriodRequestSchema,
  taxStatusPeriodSchema,
  taxStatusResponseSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { access, validate, type AppEnv } from '../../../kernel/index.ts';
import { createTaxStatusPeriod, getTaxStatus } from './service.ts';

export const taxStatusRoutes = new Hono<AppEnv>()
  .get('/tax-status', access({ kind: 'workspace', permission: 'read' }), async (c) =>
    c.json(taxStatusResponseSchema.parse(await getTaxStatus(c.get('ctx')))),
  )
  .post(
    '/tax-status',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('json', createTaxStatusPeriodRequestSchema),
    async (c) => {
      const created = await createTaxStatusPeriod(c.get('ctx'), c.req.valid('json'));
      return c.json(taxStatusPeriodSchema.parse(created), 201);
    },
  );
