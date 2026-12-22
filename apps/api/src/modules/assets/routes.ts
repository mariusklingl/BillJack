// `/api/v1/assets` – validation and service calls only. Reading needs `read` (API tokens with
// the scope `read`), the register as PDF `export_year`, everything that writes `write` (not
// reachable by tokens). Every GET reads only.
import {
  assetListQuerySchema,
  assetListResponseSchema,
  assetPathSchema,
  assetPrefillQuerySchema,
  assetPrefillSchema,
  assetRegisterQuerySchema,
  assetRegisterSchema,
  assetSchema,
  bookDepreciationRequestSchema,
  bookDepreciationResultSchema,
  createAssetRequestSchema,
  disposeAssetRequestSchema,
  updateAssetRequestSchema,
  type FileRef,
} from '@billjack/contracts';
import type { RenderAssetRegisterPdf } from '@billjack/pdf';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import {
  AppError,
  access,
  fileResponse,
  validate,
  type AppEnv,
  type Ctx,
} from '../../kernel/index.ts';
import * as settings from '../settings/public.ts';
import {
  bookDepreciationThrough,
  createAsset,
  disposeAsset,
  getAsset,
  listAssets,
  prefill,
  register,
  removeAsset,
  updateAsset,
} from './service.ts';

export interface AssetsDeps {
  readonly renderPdf: RenderAssetRegisterPdf;
}

const read = access({ kind: 'workspace', permission: 'read', token: 'read' });
const exportYear = access({ kind: 'workspace', permission: 'export_year' });
const write = access({ kind: 'workspace', permission: 'write' });

async function companyName(ctx: Ctx): Promise<string> {
  try {
    return (await settings.getIssuerSnapshot(ctx, ctx.clock.today())).name;
  } catch (error) {
    // Incomplete company data does not stop the register; the PDF goes without a name.
    if (error instanceof AppError && error.code === 'COMPANY_INCOMPLETE') return '';
    throw error;
  }
}

export function assetRoutes(deps: AssetsDeps) {
  return new Hono<AppEnv>()
    .get('/', read, validate('query', assetListQuerySchema), async (c) =>
      c.json(
        assetListResponseSchema.parse({
          items: await listAssets(c.get('ctx'), c.req.valid('query')),
        }),
      ),
    )
    .get('/prefill', read, validate('query', assetPrefillQuerySchema), async (c) => {
      const query = c.req.valid('query');
      return c.json(
        assetPrefillSchema.parse(await prefill(c.get('ctx'), query.receiptId, query.receiptItemId)),
      );
    })
    .get('/register', read, validate('query', assetRegisterQuerySchema), async (c) =>
      c.json(assetRegisterSchema.parse(await register(c.get('ctx'), c.req.valid('query').year))),
    )
    .get('/register/pdf', exportYear, validate('query', assetRegisterQuerySchema), async (c) => {
      const ctx = c.get('ctx');
      const data = await register(ctx, c.req.valid('query').year);
      const bytes = await deps.renderPdf({
        register: data,
        companyName: await companyName(ctx),
        asOf: ctx.clock.now().toISOString(),
      });
      const ref: FileRef = {
        id: ctx.workspaceId,
        name: `Anlageverzeichnis-${String(data.taxYear)}.pdf`,
        mime: 'application/pdf',
        sizeBytes: bytes.byteLength,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        createdAt: ctx.clock.now().toISOString(),
      };
      return fileResponse({ ref, bytes }, 'attachment');
    })
    .post('/depreciation/book', write, validate('json', bookDepreciationRequestSchema), async (c) =>
      c.json(
        bookDepreciationResultSchema.parse(
          await bookDepreciationThrough(c.get('ctx'), c.req.valid('json').year),
        ),
      ),
    )
    .post('/', write, validate('json', createAssetRequestSchema), async (c) =>
      c.json(assetSchema.parse(await createAsset(c.get('ctx'), c.req.valid('json'))), 201),
    )
    .get('/:id', read, validate('param', assetPathSchema), async (c) =>
      c.json(assetSchema.parse(await getAsset(c.get('ctx'), c.req.valid('param').id))),
    )
    .put(
      '/:id',
      write,
      validate('param', assetPathSchema),
      validate('json', updateAssetRequestSchema),
      async (c) =>
        c.json(
          assetSchema.parse(
            await updateAsset(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
          ),
        ),
    )
    .post(
      '/:id/dispose',
      write,
      validate('param', assetPathSchema),
      validate('json', disposeAssetRequestSchema),
      async (c) =>
        c.json(
          assetSchema.parse(
            await disposeAsset(c.get('ctx'), c.req.valid('param').id, c.req.valid('json')),
          ),
        ),
    )
    .delete('/:id', write, validate('param', assetPathSchema), async (c) => {
      await removeAsset(c.get('ctx'), c.req.valid('param').id);
      return c.body(null, 204);
    });
}
