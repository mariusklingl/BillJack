// `/api/v1/export` – validation and service calls only. The full export is for the owner
// (`manage`), the export for the tax adviser needs `export_year`. Nothing here is open to API
// tokens: an archive holds everything. Downloading is a POST: the address is used up by it, and a
// GET never changes anything.
import {
  createFullExportRequestSchema,
  createTaxYearExportRequestSchema,
  exportDownloadTicketSchema,
  exportJobListResponseSchema,
  exportJobPathSchema,
  exportJobSchema,
  exportTicketPathSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import {
  access,
  validate,
  type AppEnv,
  type ExportSource,
  type WorkspaceJob,
} from '../../kernel/index.ts';
import type { BuildExportData } from './jobs.ts';
import { download, getJob, issueTicket, listJobs, requestExport } from './service.ts';

const exportYear = access({ kind: 'workspace', permission: 'export_year' });
// The full export holds everything: it needs a fresh check of password and second factor.
const fullExport = access({ kind: 'workspace', permission: 'manage', reauth: true });
// The answer is the one-time address of the archive: never stored for a replay.
const ticket = access({ kind: 'workspace', permission: 'export_year', secretResponse: true });

export function exportRoutes(buildJob: WorkspaceJob<BuildExportData>) {
  const enqueueBuild = (ctx: Parameters<typeof requestExport>[0], jobId: string): Promise<void> =>
    ctx.enqueue(buildJob, { jobId });
  return new Hono<AppEnv>()
    .get('/jobs', exportYear, async (c) =>
      c.json(exportJobListResponseSchema.parse({ items: await listJobs(c.get('ctx')) })),
    )
    .get('/jobs/:id', exportYear, validate('param', exportJobPathSchema), async (c) =>
      c.json(exportJobSchema.parse(await getJob(c.get('ctx'), c.req.valid('param').id))),
    )
    .post('/full', fullExport, validate('json', createFullExportRequestSchema), async (c) =>
      c.json(
        exportJobSchema.parse(await requestExport(c.get('ctx'), 'full', null, enqueueBuild)),
        201,
      ),
    )
    .post('/tax-year', exportYear, validate('json', createTaxYearExportRequestSchema), async (c) =>
      c.json(
        exportJobSchema.parse(
          await requestExport(c.get('ctx'), 'tax_year', c.req.valid('json').year, enqueueBuild),
        ),
        201,
      ),
    )
    .post('/jobs/:id/ticket', ticket, validate('param', exportJobPathSchema), async (c) =>
      c.json(
        exportDownloadTicketSchema.parse(await issueTicket(c.get('ctx'), c.req.valid('param').id)),
      ),
    )
    .post('/download/:ticket', exportYear, validate('param', exportTicketPathSchema), async (c) =>
      download(c.get('ctx'), c.req.valid('param').ticket),
    );
}

export type { ExportSource };
