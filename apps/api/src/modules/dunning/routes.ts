// `/api/v1/dunning` – validation and service calls only. Reading routes are open to API tokens
// (`read`), creating a letter needs `finalize` (it is a frozen record); the levels are settings and
// stay with people (no token). Sending goes through `/delivery` (`send`).
import {
  createDunningNoticeRequestSchema,
  dunningCandidateListSchema,
  dunningCandidateQuerySchema,
  dunningNoticeListQuerySchema,
  dunningNoticeListSchema,
  dunningNoticeSchema,
  dunningPdfQuerySchema,
  dunningSettingsSchema,
  idSchema,
  saveDunningSettingsRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import type { DunningDeps } from './deps.ts';
import {
  createNotice,
  getSettings,
  listCandidates,
  listNotices,
  noticePdfResponse,
  requireNotice,
  saveSettings,
} from './service.ts';

const idParam = z.object({ id: idSchema });

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });

export function dunningRoutes(deps: DunningDeps) {
  return new Hono<AppEnv>()
    .get('/settings', access({ kind: 'workspace', permission: 'read' }), async (c) =>
      c.json(dunningSettingsSchema.parse(await getSettings(c.get('ctx')))),
    )
    .put(
      '/settings',
      access({ kind: 'workspace', permission: 'manage' }),
      validate('json', saveDunningSettingsRequestSchema),
      async (c) =>
        c.json(
          dunningSettingsSchema.parse(await saveSettings(c.get('ctx'), c.req.valid('json').levels)),
        ),
    )
    .get('/candidates', read, validate('query', dunningCandidateQuerySchema), async (c) =>
      c.json(
        dunningCandidateListSchema.parse({
          items: await listCandidates(c.get('ctx'), c.req.valid('query').scope),
        }),
      ),
    )
    .get('/notices', read, validate('query', dunningNoticeListQuerySchema), async (c) =>
      c.json(
        dunningNoticeListSchema.parse({
          items: await listNotices(c.get('ctx'), c.req.valid('query').invoiceId),
        }),
      ),
    )
    .post(
      '/notices',
      access({ kind: 'workspace', permission: 'write', token: 'finalize' }),
      validate('json', createDunningNoticeRequestSchema),
      async (c) => {
        const { notice, created } = await createNotice(c.get('ctx'), deps, c.req.valid('json'));
        return c.json(dunningNoticeSchema.parse(notice), created ? 201 : 200);
      },
    )
    .get('/notices/:id', read, validate('param', idParam), async (c) =>
      c.json(dunningNoticeSchema.parse(await requireNotice(c.get('ctx'), c.req.valid('param').id))),
    )
    .get(
      '/notices/:id/pdf',
      read,
      validate('param', idParam),
      validate('query', dunningPdfQuerySchema),
      async (c) =>
        noticePdfResponse(
          c.get('ctx'),
          c.req.valid('param').id,
          c.req.valid('query').download === '1',
        ),
    );
}
