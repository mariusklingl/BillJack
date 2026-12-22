// `/api/v1/activities` – the timeline of a contact, invoice or receipt. The activities themselves
// live in the kernel (`listActivities`); this route only checks that the record exists in the
// workspace – an unknown ID or one of another workspace is a 404, like everywhere else.
import {
  activityListQuerySchema,
  activityListResponseSchema,
  type ActivityEntityType,
} from '@billjack/contracts';
import { Hono } from 'hono';
import {
  access,
  listActivities,
  notFound,
  validate,
  type AppEnv,
  type Ctx,
} from '../../kernel/index.ts';
import * as contacts from '../contacts/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';

async function recordExists(ctx: Ctx, type: ActivityEntityType, id: string): Promise<boolean> {
  switch (type) {
    case 'contact':
      return (await contacts.getContact(ctx, id)) !== null;
    case 'invoice':
      return (await invoices.getInvoice(ctx, id)) !== null;
    case 'receipt':
      return (await receipts.getReceipt(ctx, id)) !== null;
  }
}

// Not reachable with an API token: the timeline is for people in the interface.
export const activityRoutes = new Hono<AppEnv>().get(
  '/',
  access({ kind: 'workspace', permission: 'read' }),
  validate('query', activityListQuerySchema),
  async (c) => {
    const ctx = c.get('ctx');
    const query = c.req.valid('query');
    if (!(await recordExists(ctx, query.entityType, query.entityId))) throw notFound('Record');
    return c.json(activityListResponseSchema.parse(await listActivities(ctx, query)));
  },
);
