import { layoutSettingsSchema, updateLayoutSettingsRequestSchema } from '@billjack/contracts';
import { Hono } from 'hono';
import { access, validate, type AppEnv } from '../../../kernel/index.ts';
import { getLayoutSettings, updateLayoutSettings } from './service.ts';

export const layoutRoutes = new Hono<AppEnv>()
  .get('/layout', access({ kind: 'workspace', permission: 'read' }), async (c) =>
    c.json(layoutSettingsSchema.parse(await getLayoutSettings(c.get('ctx')))),
  )
  .put(
    '/layout',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('json', updateLayoutSettingsRequestSchema),
    async (c) =>
      c.json(
        layoutSettingsSchema.parse(await updateLayoutSettings(c.get('ctx'), c.req.valid('json'))),
      ),
  );
