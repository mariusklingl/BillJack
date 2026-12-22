// `/api/v1/migration` – validation and service calls only. Taking over data needs `manage` and a
// session: no API token reaches these routes. Files come as multipart; one old invoice per
// request, because a request body is limited to one file.
import {
  analyzeImportFieldsSchema,
  importAnalysisSchema,
  importCommitFieldsSchema,
  importFormFieldsSchema,
  importReportSchema,
  legacyInvoiceFieldsSchema,
  legacyInvoiceResultSchema,
  MAX_IMPORT_BYTES,
  migrationSummarySchema,
  setStartNumberRequestSchema,
  startNumberStateSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, AppError, validate, type AppEnv } from '../../kernel/index.ts';
import {
  analyzeFile,
  changeStartNumber,
  previewImport,
  runImport,
  summary,
  takeOverLegacyInvoice,
  type Upload,
} from './service.ts';

const fileField = z.instanceof(File);
const analyzeForm = analyzeImportFieldsSchema.extend({ file: fileField });
const previewForm = importFormFieldsSchema.extend({ file: fileField });
const importForm = importCommitFieldsSchema.extend({ file: fileField });
const legacyForm = legacyInvoiceFieldsSchema.extend({ file: fileField });

// Session only (no `token`): the takeover changes a lot at once and is meant for a person.
const manage = access({ kind: 'workspace', permission: 'manage' });

/** Checks the size before the file is read into memory. */
async function uploadOf(file: File): Promise<Upload> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'File too large', { maxBytes: MAX_IMPORT_BYTES });
  }
  return { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name };
}

export const migrationRoutes = new Hono<AppEnv>()
  .get('/summary', manage, async (c) =>
    c.json(migrationSummarySchema.parse(await summary(c.get('ctx')))),
  )
  .post('/analyze', manage, validate('form', analyzeForm), async (c) => {
    const { file, kind } = c.req.valid('form');
    return c.json(importAnalysisSchema.parse(analyzeFile(await uploadOf(file), kind)));
  })
  .post('/preview', manage, validate('form', previewForm), async (c) => {
    const { file, kind, mapping } = c.req.valid('form');
    const report = await previewImport(c.get('ctx'), await uploadOf(file), kind, mapping);
    return c.json(importReportSchema.parse(report));
  })
  .post('/import', manage, validate('form', importForm), async (c) => {
    const { file, kind, mapping } = c.req.valid('form');
    const report = await runImport(c.get('ctx'), await uploadOf(file), kind, mapping);
    return c.json(importReportSchema.parse(report), 201);
  })
  .post('/legacy-invoices', manage, validate('form', legacyForm), async (c) => {
    const { file, ...fields } = c.req.valid('form');
    const result = await takeOverLegacyInvoice(c.get('ctx'), await uploadOf(file), fields);
    return c.json(legacyInvoiceResultSchema.parse(result), result.invoiceId === null ? 200 : 201);
  })
  .post(
    '/number-sequences',
    // Number ranges decide the numbers of invoices: changing one needs a fresh check.
    access({ kind: 'workspace', permission: 'manage', reauth: true }),
    validate('json', setStartNumberRequestSchema),
    async (c) => {
      const { type, nextValue } = c.req.valid('json');
      const state = await changeStartNumber(c.get('ctx'), type, nextValue);
      return c.json(startNumberStateSchema.parse(state));
    },
  );
