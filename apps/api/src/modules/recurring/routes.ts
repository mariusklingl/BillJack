// `/api/v1/recurring` – validation and service calls only. Reading needs `read`, everything else
// `write`; none of it is reachable with an API token. Fixed paths come before `/:id`.
import {
  idSchema,
  recurringAttentionResponseSchema,
  recurringListQuerySchema,
  recurringListResponseSchema,
  recurringRunListResponseSchema,
  recurringRunSchema,
  recurringSummarySchema,
  recurringTemplateInputSchema,
  recurringTemplateSchema,
  updateRecurringTemplateRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { attentionItems } from './attention.ts';
import {
  acknowledgeRun,
  generateNow,
  generateRun,
  listRunsOf,
  skipRun,
  type RecurringDeps,
} from './runner.ts';
import {
  createTemplate,
  endTemplate,
  listTemplates,
  pauseTemplate,
  requireTemplate,
  resumeTemplate,
  templateSummary,
  updateTemplate,
} from './templates.ts';

const idParam = z.object({ id: idSchema });
const runParam = z.object({ runId: idSchema });
const summaryQuerySchema = recurringListQuerySchema.pick({ q: true, contactId: true });

// Tokens may read; a template bills and sends on its own, so changing one needs a person.
const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const write = access({ kind: 'workspace', permission: 'write' });

export function recurringRoutes(deps: RecurringDeps) {
  return new Hono<AppEnv>()
    .get('/', read, validate('query', recurringListQuerySchema), async (c) =>
      c.json(
        recurringListResponseSchema.parse(await listTemplates(c.get('ctx'), c.req.valid('query'))),
      ),
    )
    .get('/summary', read, validate('query', summaryQuerySchema), async (c) =>
      c.json(
        recurringSummarySchema.parse(await templateSummary(c.get('ctx'), c.req.valid('query'))),
      ),
    )
    .get('/attention', read, async (c) =>
      c.json(recurringAttentionResponseSchema.parse({ items: await attentionItems(c.get('ctx')) })),
    )
    .post('/', write, validate('json', recurringTemplateInputSchema), async (c) =>
      c.json(
        recurringTemplateSchema.parse(await createTemplate(c.get('ctx'), c.req.valid('json'))),
        201,
      ),
    )
    .post('/runs/:runId/generate', write, validate('param', runParam), async (c) =>
      c.json(
        recurringRunSchema.parse(await generateRun(c.get('ctx'), deps, c.req.valid('param').runId)),
      ),
    )
    .post('/runs/:runId/skip', write, validate('param', runParam), async (c) =>
      c.json(recurringRunSchema.parse(await skipRun(c.get('ctx'), c.req.valid('param').runId))),
    )
    .post('/runs/:runId/acknowledge', write, validate('param', runParam), async (c) =>
      c.json(
        recurringRunSchema.parse(await acknowledgeRun(c.get('ctx'), c.req.valid('param').runId)),
      ),
    )
    .get('/:id', read, validate('param', idParam), async (c) =>
      c.json(
        recurringTemplateSchema.parse(await requireTemplate(c.get('ctx'), c.req.valid('param').id)),
      ),
    )
    .put(
      '/:id',
      write,
      validate('param', idParam),
      validate('json', updateRecurringTemplateRequestSchema),
      async (c) =>
        c.json(
          recurringTemplateSchema.parse(
            await updateTemplate(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
          ),
        ),
    )
    .post('/:id/pause', write, validate('param', idParam), async (c) =>
      c.json(
        recurringTemplateSchema.parse(await pauseTemplate(c.get('ctx'), c.req.valid('param').id)),
      ),
    )
    .post('/:id/resume', write, validate('param', idParam), async (c) =>
      c.json(
        recurringTemplateSchema.parse(await resumeTemplate(c.get('ctx'), c.req.valid('param').id)),
      ),
    )
    .post('/:id/end', write, validate('param', idParam), async (c) =>
      c.json(
        recurringTemplateSchema.parse(await endTemplate(c.get('ctx'), c.req.valid('param').id)),
      ),
    )
    .post('/:id/generate', write, validate('param', idParam), async (c) =>
      c.json(
        recurringRunSchema.parse(await generateNow(c.get('ctx'), deps, c.req.valid('param').id)),
        201,
      ),
    )
    .get('/:id/runs', read, validate('param', idParam), async (c) =>
      c.json(
        recurringRunListResponseSchema.parse({
          items: await listRunsOf(c.get('ctx'), c.req.valid('param').id),
        }),
      ),
    );
}
