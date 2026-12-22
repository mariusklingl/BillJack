import { replaceUnitsRequestSchema, unitsResponseSchema } from '@billjack/contracts';
import { Hono } from 'hono';
import { access, validate, type AppEnv } from '../../../kernel/index.ts';
import { listUnits, replaceUnits } from './service.ts';

export const unitsRoutes = new Hono<AppEnv>()
  .get('/units', access({ kind: 'workspace', permission: 'read' }), async (c) =>
    c.json(unitsResponseSchema.parse(await listUnits(c.get('ctx')))),
  )
  .put(
    '/units',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('json', replaceUnitsRequestSchema),
    async (c) =>
      c.json(unitsResponseSchema.parse(await replaceUnits(c.get('ctx'), c.req.valid('json')))),
  );
