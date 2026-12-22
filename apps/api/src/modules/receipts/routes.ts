// `/api/v1/receipts` – validation and service calls only. Reading needs `read`, everything else
// `write`. Fixed paths come before `/:id`, so `summary` is never read as an ID.
import {
  cancelReceiptRequestSchema,
  cancelReceiptResponseSchema,
  createReceiptDraftRequestSchema,
  finalizeReceiptRequestSchema,
  idSchema,
  receiptCheckResponseSchema,
  receiptExportQuerySchema,
  receiptFileQuerySchema,
  receiptListQuerySchema,
  receiptListResponseSchema,
  receiptSchema,
  receiptSummaryQuerySchema,
  receiptSummaryResponseSchema,
  receiptUploadFieldsSchema,
  receiptUploadResponseSchema,
  updateReceiptDraftRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, validate, type AppEnv } from '../../kernel/index.ts';
import { cancelReceipt } from './cancel.ts';
import { checkDraft } from './check.ts';
import {
  assertSize,
  fileOf,
  removeFile,
  replaceFile,
  uploadReceipt,
  type Upload,
} from './files.ts';
import { finalizeReceipt } from './finalize.ts';
import { exportReceipts, listReceipts, receiptSummary } from './list.ts';
import { createDraft, discardDraft, requireReceipt, updateDraft } from './service.ts';

const idParam = z.object({ id: idSchema });

const fileField = z.instanceof(File);
const uploadForm = receiptUploadFieldsSchema.extend({ file: fileField });
const replaceForm = z.object({ file: fileField });

// Token scopes: reading `read`, drafts and uploads `draft`, finalizing and
// cancelling `finalize`; the CSV export stays with sessions.
const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const readSession = access({ kind: 'workspace', permission: 'read' });
const write = access({ kind: 'workspace', permission: 'write', token: 'draft' });
const finalize = access({ kind: 'workspace', permission: 'write', token: 'finalize' });

/** Checks the size before the file is read into memory. */
async function uploadOf(file: File): Promise<Upload> {
  assertSize(file.size);
  return { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name };
}

export const receiptRoutes = new Hono<AppEnv>()
  .get('/', read, validate('query', receiptListQuerySchema), async (c) =>
    c.json(receiptListResponseSchema.parse(await listReceipts(c.get('ctx'), c.req.valid('query')))),
  )
  .get('/summary', read, validate('query', receiptSummaryQuerySchema), async (c) =>
    c.json(
      receiptSummaryResponseSchema.parse(await receiptSummary(c.get('ctx'), c.req.valid('query'))),
    ),
  )
  .get('/export', readSession, validate('query', receiptExportQuerySchema), async (c) =>
    exportReceipts(c.get('ctx'), c.req.valid('query')),
  )
  .post('/', write, validate('json', createReceiptDraftRequestSchema), async (c) =>
    c.json(receiptSchema.parse(await createDraft(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .post('/upload', write, validate('form', uploadForm), async (c) => {
    const { file, direction } = c.req.valid('form');
    const result = await uploadReceipt(c.get('ctx'), await uploadOf(file), direction);
    return c.json(receiptUploadResponseSchema.parse(result), 201);
  })
  .get('/:id', read, validate('param', idParam), async (c) =>
    c.json(receiptSchema.parse(await requireReceipt(c.get('ctx'), c.req.valid('param').id))),
  )
  .put(
    '/:id',
    write,
    validate('param', idParam),
    validate('json', updateReceiptDraftRequestSchema),
    async (c) => {
      const { revision, content } = c.req.valid('json');
      const receipt = await updateDraft(c.get('ctx'), c.req.valid('param').id, revision, content);
      return c.json(receiptSchema.parse(receipt));
    },
  )
  .delete('/:id', write, validate('param', idParam), async (c) => {
    await discardDraft(c.get('ctx'), c.req.valid('param').id);
    return c.body(null, 204);
  })
  .get(
    '/:id/file',
    read,
    validate('param', idParam),
    validate('query', receiptFileQuerySchema),
    async (c) =>
      fileOf(c.get('ctx'), c.req.valid('param').id, c.req.valid('query').download === '1'),
  )
  .put('/:id/file', write, validate('param', idParam), validate('form', replaceForm), async (c) => {
    const result = await replaceFile(
      c.get('ctx'),
      c.req.valid('param').id,
      await uploadOf(c.req.valid('form').file),
    );
    return c.json(receiptUploadResponseSchema.parse(result));
  })
  .delete('/:id/file', write, validate('param', idParam), async (c) =>
    c.json(receiptSchema.parse(await removeFile(c.get('ctx'), c.req.valid('param').id))),
  )
  .get('/:id/check', read, validate('param', idParam), async (c) =>
    c.json(
      receiptCheckResponseSchema.parse(await checkDraft(c.get('ctx'), c.req.valid('param').id)),
    ),
  )
  .post(
    '/:id/finalize',
    finalize,
    validate('param', idParam),
    validate('json', finalizeReceiptRequestSchema),
    async (c) =>
      c.json(
        receiptSchema.parse(
          await finalizeReceipt(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .post(
    '/:id/cancel',
    finalize,
    validate('param', idParam),
    validate('json', cancelReceiptRequestSchema),
    async (c) =>
      c.json(
        cancelReceiptResponseSchema.parse(
          await cancelReceipt(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  );
