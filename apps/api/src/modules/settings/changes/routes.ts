import { settingsChangesQuerySchema, settingsChangesResponseSchema } from '@billjack/contracts';
import { Hono } from 'hono';
import { access, validate, type AppEnv } from '../../../kernel/index.ts';
import { listSettingsChanges } from './service.ts';

export const changesRoutes = new Hono<AppEnv>().get(
  '/changes',
  access({ kind: 'workspace', permission: 'manage' }),
  validate('query', settingsChangesQuerySchema),
  async (c) =>
    c.json(
      settingsChangesResponseSchema.parse(
        await listSettingsChanges(c.get('ctx'), c.req.valid('query')),
      ),
    ),
);
