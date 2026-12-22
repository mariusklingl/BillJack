// `/api/v1/tax-reserve` – validation and service calls only. Reading needs `read`; the overview
// and the notices are open to API tokens with the scope `read`. The settings route stays closed
// to tokens like every settings page. Changing the setting and entering a notice needs `manage`
// (owners and administrators) and no token reaches it.
import {
  createTaxPrepaymentNoticeRequestSchema,
  saveTaxReserveSettingsRequestSchema,
  taxPrepaymentNoticeListSchema,
  taxPrepaymentNoticeQuerySchema,
  taxPrepaymentNoticeSchema,
  taxReserveOverviewSchema,
  taxReserveSettingsSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { createNotice, getSettings, listNotices, overview, saveSettings } from './service.ts';

const read = access({ kind: 'workspace', permission: 'read' });
const readOrToken = access({ kind: 'workspace', permission: 'read', token: 'read' });
const manage = access({ kind: 'workspace', permission: 'manage' });

export const taxReserveRoutes = new Hono<AppEnv>()
  .get('/', readOrToken, async (c) =>
    c.json(taxReserveOverviewSchema.parse(await overview(c.get('ctx')))),
  )
  .get('/settings', read, async (c) =>
    c.json(taxReserveSettingsSchema.parse(await getSettings(c.get('ctx')))),
  )
  .put('/settings', manage, validate('json', saveTaxReserveSettingsRequestSchema), async (c) =>
    c.json(taxReserveSettingsSchema.parse(await saveSettings(c.get('ctx'), c.req.valid('json')))),
  )
  .get('/notices', readOrToken, validate('query', taxPrepaymentNoticeQuerySchema), async (c) =>
    c.json(
      taxPrepaymentNoticeListSchema.parse(
        await listNotices(c.get('ctx'), c.req.valid('query').year),
      ),
    ),
  )
  .post('/notices', manage, validate('json', createTaxPrepaymentNoticeRequestSchema), async (c) =>
    c.json(
      taxPrepaymentNoticeSchema.parse(await createNotice(c.get('ctx'), c.req.valid('json'))),
      201,
    ),
  );
