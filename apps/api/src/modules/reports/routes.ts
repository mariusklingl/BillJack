// `/api/v1/reports` – validation and service calls only. Reading needs `read`, the files of the
// EÜR `export_year` (auditors with `readonly` have it), closing a year `manage` (owner only).
// Every GET reads only.
import {
  closeYearRequestSchema,
  euerEntriesQuerySchema,
  euerEntriesResponseSchema,
  euerExportQuerySchema,
  euerQuerySchema,
  euerReportSchema,
  euerSnapshotListResponseSchema,
  euerSnapshotSchema,
  reverseChargeOverviewSchema,
  reverseChargeQuerySchema,
  yearEndCheckSchema,
  yearEndPathSchema,
  type FileRef,
} from '@billjack/contracts';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { access, fileResponse, notFound, validate, type AppEnv } from '../../kernel/index.ts';
import { euerEntries, euerReport, viewEntries } from './euer.ts';
import {
  closeYear,
  euerCsv,
  euerPdf,
  listSnapshots,
  reverseChargeOverview,
  snapshotPdf,
  yearEndCheck,
  type ReportsDeps,
} from './service.ts';

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const exportYear = access({ kind: 'workspace', permission: 'export_year' });
const manage = access({ kind: 'workspace', permission: 'manage' });

/** A generated file (not stored) with the same safe headers as a stored one. */
function generatedFile(bytes: Uint8Array, name: string, mime: string, id: string): Response {
  const ref: FileRef = {
    id,
    name,
    mime,
    sizeBytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    createdAt: new Date().toISOString(),
  };
  return fileResponse({ ref, bytes }, 'attachment');
}

export function reportRoutes(deps: ReportsDeps) {
  return new Hono<AppEnv>()
    .get('/euer', read, validate('query', euerQuerySchema), async (c) =>
      c.json(
        euerReportSchema.parse(
          await euerReport(c.get('ctx'), c.req.valid('query'), deps.schemaFor),
        ),
      ),
    )
    .get('/euer/entries', read, validate('query', euerEntriesQuerySchema), async (c) => {
      const ctx = c.get('ctx');
      const query = c.req.valid('query');
      const lineNo = query.bucket === 'unassigned' ? undefined : query.lineNo;
      const entries = await euerEntries(ctx, { ...query, lineNo }, deps.schemaFor);
      return c.json(
        euerEntriesResponseSchema.parse({
          lineNo: lineNo ?? null,
          valueCents: entries.reduce((sum, entry) => sum + entry.valueCents, 0),
          nonDeductibleCents: entries.reduce((sum, entry) => sum + entry.nonDeductibleCents, 0),
          items: await viewEntries(ctx, entries),
        }),
      );
    })
    .get('/euer/csv', exportYear, validate('query', euerExportQuerySchema), async (c) => {
      const { text, name } = await euerCsv(c.get('ctx'), deps, c.req.valid('query'));
      return generatedFile(
        new TextEncoder().encode(text),
        name,
        'text/csv',
        c.get('ctx').workspaceId,
      );
    })
    .get('/euer/pdf', exportYear, validate('query', euerQuerySchema), async (c) => {
      const { bytes, name } = await euerPdf(c.get('ctx'), deps, c.req.valid('query'));
      return generatedFile(bytes, name, 'application/pdf', c.get('ctx').workspaceId);
    })
    .get('/reverse-charge', read, validate('query', reverseChargeQuerySchema), async (c) =>
      c.json(
        reverseChargeOverviewSchema.parse(
          await reverseChargeOverview(c.get('ctx'), c.req.valid('query').year),
        ),
      ),
    )
    .get('/year-end/:year', read, validate('param', yearEndPathSchema), async (c) =>
      c.json(
        yearEndCheckSchema.parse(
          await yearEndCheck(c.get('ctx'), c.req.valid('param').year, deps.schemaFor),
        ),
      ),
    )
    .post(
      '/year-end/:year/close',
      manage,
      validate('param', yearEndPathSchema),
      validate('json', closeYearRequestSchema),
      async (c) =>
        c.json(
          euerSnapshotSchema.parse(
            await closeYear(
              c.get('ctx'),
              deps,
              c.req.valid('param').year,
              c.req.valid('json').confirmYear,
            ),
          ),
          201,
        ),
    )
    .get('/snapshots', read, async (c) =>
      c.json(euerSnapshotListResponseSchema.parse({ items: await listSnapshots(c.get('ctx')) })),
    )
    .get('/snapshots/:year/pdf', exportYear, validate('param', yearEndPathSchema), async (c) => {
      const file = await snapshotPdf(c.get('ctx'), c.req.valid('param').year);
      if (!file) throw notFound();
      return fileResponse(file, 'attachment');
    });
}
