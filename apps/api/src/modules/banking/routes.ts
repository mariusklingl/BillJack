// `/api/v1/bank` – validation and service calls only. Reading needs `read`, everything else
// `write`. Fixed paths come before `/:id`, so `summary` is never read as an ID.
import {
  bankImportListQuerySchema,
  coverageConfirmationSchema,
  coverageQuerySchema,
  coverageResponseSchema,
  createCoverageConfirmationRequestSchema,
  bankImportMappingResponseSchema,
  bankImportMappingSchema,
  bankImportListResponseSchema,
  bankImportSchema,
  confirmImportFieldsSchema,
  createManualTransactionRequestSchema,
  createPaymentAccountRequestSchema,
  idSchema,
  importPreviewResponseSchema,
  paymentAccountListQuerySchema,
  paymentAccountListResponseSchema,
  paymentAccountSchema,
  saveImportMappingFieldsSchema,
  transactionDetailSchema,
  transactionListQuerySchema,
  transactionListResponseSchema,
  ignoreTransactionRequestSchema,
  transactionSchema,
  transactionSummaryQuerySchema,
  transactionSummaryResponseSchema,
  updatePaymentAccountRequestSchema,
  updateTransactionNoteRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, fileResponse, validate, type AppEnv } from '../../kernel/index.ts';
import { confirmCoverage, coverageResponse, withdrawCoverage } from './coverage.ts';
import {
  archiveAccount,
  createAccount,
  listAccounts,
  requireAccount,
  unarchiveAccount,
  updateAccount,
} from './accounts.ts';
import {
  assertSize,
  confirmImport,
  listImports,
  previewImport,
  readStoredImportFile,
  requireImport,
  type Upload,
} from './imports.ts';
import { getImportMapping, saveImportMapping } from './mappings.ts';
import {
  changeNote,
  createManualTransaction,
  ignoreTransaction,
  listTransactions,
  transactionDetail,
  transactionSummary,
  unignoreTransaction,
} from './transactions.ts';

const idParam = z.object({ id: idSchema });

const fileField = z.instanceof(File);
const previewForm = z.object({ file: fileField, accountId: idSchema });
const confirmForm = confirmImportFieldsSchema.extend({ file: fileField });
const mappingForm = saveImportMappingFieldsSchema.extend({ file: fileField });

// Token scopes: reading `read`, everything that changes accounts, imports or
// transactions `bank`.
const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const write = access({ kind: 'workspace', permission: 'write', token: 'bank' });
// A column mapping is a lasting setting of the account: no API token reaches it.
const readSetting = access({ kind: 'workspace', permission: 'read' });
const writeSetting = access({ kind: 'workspace', permission: 'write' });

/** Checks the size before the file is read into memory. */
async function uploadOf(file: File): Promise<Upload> {
  assertSize(file.size);
  return { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name };
}

export const bankRoutes = new Hono<AppEnv>()
  // ── accounts ──
  .get('/accounts', read, validate('query', paymentAccountListQuerySchema), async (c) => {
    const result = await listAccounts(c.get('ctx'), {
      includeArchived: c.req.valid('query').archived === 'include',
    });
    return c.json(paymentAccountListResponseSchema.parse(result));
  })
  .post('/accounts', write, validate('json', createPaymentAccountRequestSchema), async (c) =>
    c.json(paymentAccountSchema.parse(await createAccount(c.get('ctx'), c.req.valid('json'))), 201),
  )
  .get('/accounts/:id', read, validate('param', idParam), async (c) =>
    c.json(paymentAccountSchema.parse(await requireAccount(c.get('ctx'), c.req.valid('param').id))),
  )
  .patch(
    '/accounts/:id',
    write,
    validate('param', idParam),
    validate('json', updatePaymentAccountRequestSchema),
    async (c) =>
      c.json(
        paymentAccountSchema.parse(
          await updateAccount(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .post('/accounts/:id/archive', write, validate('param', idParam), async (c) =>
    c.json(paymentAccountSchema.parse(await archiveAccount(c.get('ctx'), c.req.valid('param').id))),
  )
  .post('/accounts/:id/unarchive', write, validate('param', idParam), async (c) =>
    c.json(
      paymentAccountSchema.parse(await unarchiveAccount(c.get('ctx'), c.req.valid('param').id)),
    ),
  )
  // ── column mapping (`custom_csv`) ──
  .get('/accounts/:id/import-mapping', readSetting, validate('param', idParam), async (c) =>
    c.json(
      bankImportMappingResponseSchema.parse(
        await getImportMapping(c.get('ctx'), c.req.valid('param').id),
      ),
    ),
  )
  .post(
    '/accounts/:id/import-mapping',
    writeSetting,
    validate('param', idParam),
    validate('form', mappingForm),
    async (c) => {
      const { file, mapping } = c.req.valid('form');
      const saved = await saveImportMapping(
        c.get('ctx'),
        c.req.valid('param').id,
        mapping,
        await uploadOf(file),
      );
      return c.json(bankImportMappingSchema.parse(saved), 201);
    },
  )
  // ── statement coverage (R-BANK-07) ──
  .get('/coverage', read, validate('query', coverageQuerySchema), async (c) =>
    c.json(
      coverageResponseSchema.parse(await coverageResponse(c.get('ctx'), c.req.valid('query'))),
    ),
  )
  .post(
    '/coverage/confirmations',
    write,
    validate('json', createCoverageConfirmationRequestSchema),
    async (c) =>
      c.json(
        coverageConfirmationSchema.parse(await confirmCoverage(c.get('ctx'), c.req.valid('json'))),
        201,
      ),
  )
  .post('/coverage/confirmations/:id/withdraw', write, validate('param', idParam), async (c) =>
    c.json(
      coverageConfirmationSchema.parse(
        await withdrawCoverage(c.get('ctx'), c.req.valid('param').id),
      ),
      201,
    ),
  )
  // ── import ──
  .post('/imports/preview', write, validate('form', previewForm), async (c) => {
    const { file, accountId } = c.req.valid('form');
    const preview = await previewImport(c.get('ctx'), accountId, await uploadOf(file));
    return c.json(importPreviewResponseSchema.parse(preview));
  })
  .post('/imports', write, validate('form', confirmForm), async (c) => {
    const { file, accountId, sha256, include } = c.req.valid('form');
    const imported = await confirmImport(
      c.get('ctx'),
      accountId,
      sha256,
      await uploadOf(file),
      include,
    );
    return c.json(bankImportSchema.parse(imported), 201);
  })
  .get('/imports', read, validate('query', bankImportListQuerySchema), async (c) =>
    c.json(
      bankImportListResponseSchema.parse(await listImports(c.get('ctx'), c.req.valid('query'))),
    ),
  )
  .get('/imports/:id', read, validate('param', idParam), async (c) =>
    c.json(bankImportSchema.parse(await requireImport(c.get('ctx'), c.req.valid('param').id))),
  )
  .get('/imports/:id/file', read, validate('param', idParam), async (c) =>
    // Always a download, never shown in the page (docs/security.md §6).
    fileResponse(await readStoredImportFile(c.get('ctx'), c.req.valid('param').id), 'attachment'),
  )
  // ── transactions ──
  .get('/transactions', read, validate('query', transactionListQuerySchema), async (c) =>
    c.json(
      transactionListResponseSchema.parse(
        await listTransactions(c.get('ctx'), c.req.valid('query')),
      ),
    ),
  )
  .get('/transactions/summary', read, validate('query', transactionSummaryQuerySchema), async (c) =>
    c.json(
      transactionSummaryResponseSchema.parse(
        await transactionSummary(c.get('ctx'), c.req.valid('query')),
      ),
    ),
  )
  .post('/transactions', write, validate('json', createManualTransactionRequestSchema), async (c) =>
    c.json(
      transactionSchema.parse(await createManualTransaction(c.get('ctx'), c.req.valid('json'))),
      201,
    ),
  )
  .get('/transactions/:id', read, validate('param', idParam), async (c) =>
    c.json(
      transactionDetailSchema.parse(await transactionDetail(c.get('ctx'), c.req.valid('param').id)),
    ),
  )
  .patch(
    '/transactions/:id',
    write,
    validate('param', idParam),
    validate('json', updateTransactionNoteRequestSchema),
    async (c) =>
      c.json(
        transactionSchema.parse(
          await changeNote(c.get('ctx'), c.req.valid('param').id, c.req.valid('json').note),
        ),
      ),
  )
  .post(
    '/transactions/:id/ignore',
    write,
    validate('param', idParam),
    validate('json', ignoreTransactionRequestSchema),
    async (c) =>
      c.json(
        transactionSchema.parse(
          await ignoreTransaction(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
        ),
      ),
  )
  .post('/transactions/:id/unignore', write, validate('param', idParam), async (c) =>
    c.json(
      transactionSchema.parse(await unignoreTransaction(c.get('ctx'), c.req.valid('param').id)),
    ),
  );
