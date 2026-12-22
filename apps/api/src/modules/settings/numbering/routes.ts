import {
  numberSequenceSchema,
  numberSequenceTypeSchema,
  numberSequencesResponseSchema,
  updateNumberSequenceRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../../kernel/index.ts';
import { changeNumberSequence, listNumberSequences } from './service.ts';

const typeParam = z.object({ type: numberSequenceTypeSchema });

export const numberingRoutes = new Hono<AppEnv>()
  .get('/number-sequences', access({ kind: 'workspace', permission: 'read' }), async (c) =>
    c.json(numberSequencesResponseSchema.parse(await listNumberSequences(c.get('ctx')))),
  )
  .put(
    '/number-sequences/:type',
    // Number ranges decide the numbers of invoices: changing one needs a fresh check.
    access({ kind: 'workspace', permission: 'manage', reauth: true }),
    validate('param', typeParam),
    validate('json', updateNumberSequenceRequestSchema),
    async (c) => {
      const changed = await changeNumberSequence(
        c.get('ctx'),
        c.req.valid('param').type,
        c.req.valid('json'),
      );
      return c.json(numberSequenceSchema.parse(changed));
    },
  );
