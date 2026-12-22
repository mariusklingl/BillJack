// `/api/v1/dashboard` – the overview and the worklist. Both read only (`read`, also for API
// tokens with the scope `read`); the role "Lesen" sees everything and can trigger nothing.
import { dashboardQuerySchema, workItemsResponseSchema } from '@billjack/contracts';
import { Hono } from 'hono';
import {
  access,
  requestLogger,
  validate,
  type AppEnv,
  type WorkItemSource,
} from '../../kernel/index.ts';
import { overview } from './service.ts';
import { collectWorkItems } from './work-items.ts';

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });

export function dashboardRoutes(sources: readonly WorkItemSource[]) {
  return new Hono<AppEnv>()
    .get('/', read, validate('query', dashboardQuerySchema), async (c) =>
      c.json(await overview(c.get('ctx'), c.req.valid('query'))),
    )
    .get('/work-items', read, async (c) => {
      const logger = requestLogger(c, 'dashboard');
      const items = await collectWorkItems(c.get('ctx'), sources, {
        onFailure: (source, error) => {
          logger.error('work item source failed', { source, error });
        },
      });
      return c.json(workItemsResponseSchema.parse({ items }));
    });
}
