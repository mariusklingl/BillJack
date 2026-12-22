import {
  createTextTemplateRequestSchema,
  idSchema,
  textTemplateSchema,
  textTemplatesQuerySchema,
  textTemplatesResponseSchema,
  updateTextTemplateRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../../kernel/index.ts';
import {
  changeTextTemplate,
  createTextTemplate,
  listTextTemplates,
  makeDefaultTextTemplate,
  removeTextTemplate,
} from './service.ts';

const idParam = z.object({ id: idSchema });

export const textTemplatesRoutes = new Hono<AppEnv>()
  .get(
    '/text-templates',
    access({ kind: 'workspace', permission: 'read' }),
    validate('query', textTemplatesQuerySchema),
    async (c) =>
      c.json(
        textTemplatesResponseSchema.parse(
          await listTextTemplates(c.get('ctx'), c.req.valid('query').kind),
        ),
      ),
  )
  .post(
    '/text-templates',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('json', createTextTemplateRequestSchema),
    async (c) => {
      const created = await createTextTemplate(c.get('ctx'), c.req.valid('json'));
      return c.json(textTemplateSchema.parse(created), 201);
    },
  )
  .patch(
    '/text-templates/:id',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    validate('json', updateTextTemplateRequestSchema),
    async (c) =>
      c.json(
        textTemplateSchema.parse(
          await changeTextTemplate(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .delete(
    '/text-templates/:id',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    async (c) => {
      await removeTextTemplate(c.get('ctx'), c.req.valid('param').id);
      return c.body(null, 204);
    },
  )
  // The brief names `/default`; the contract's comment says `/make-default`. Both work.
  .post(
    '/text-templates/:id/default',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    async (c) =>
      c.json(
        textTemplateSchema.parse(
          await makeDefaultTextTemplate(c.get('ctx'), c.req.valid('param').id),
        ),
      ),
  )
  .post(
    '/text-templates/:id/make-default',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    async (c) =>
      c.json(
        textTemplateSchema.parse(
          await makeDefaultTextTemplate(c.get('ctx'), c.req.valid('param').id),
        ),
      ),
  );
