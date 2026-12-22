import {
  companyBankDetailRequestSchema,
  companyBankDetailSchema,
  companyBankDetailsResponseSchema,
  companyProfileSchema,
  idSchema,
  updateCompanyProfileRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import { access, fileResponse, validate, type AppEnv } from '../../../kernel/index.ts';
import {
  changeBankDetail,
  createBankDetail,
  getBankDetails,
  getCompanyProfile,
  readCompanyLogo,
  removeBankDetail,
  removeCompanyLogo,
  setCompanyLogo,
  updateCompanyProfile,
} from './service.ts';

const idParam = z.object({ id: idSchema });
const logoForm = z.object({ file: z.instanceof(File) });

export const companyRoutes = new Hono<AppEnv>()
  .get('/company', access({ kind: 'workspace', permission: 'read' }), async (c) =>
    c.json(companyProfileSchema.parse(await getCompanyProfile(c.get('ctx')))),
  )
  .put(
    '/company',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('json', updateCompanyProfileRequestSchema),
    async (c) =>
      c.json(
        companyProfileSchema.parse(await updateCompanyProfile(c.get('ctx'), c.req.valid('json'))),
      ),
  )
  .get('/company/logo', access({ kind: 'workspace', permission: 'read' }), async (c) => {
    // Safe delivery by the kernel (docs/security.md §6): no sniffing, no scripts.
    return fileResponse(await readCompanyLogo(c.get('ctx')), 'inline');
  })
  .put(
    '/company/logo',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('form', logoForm),
    async (c) => {
      const { file } = c.req.valid('form');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const profile = await setCompanyLogo(c.get('ctx'), { bytes, originalName: file.name });
      return c.json(companyProfileSchema.parse(profile));
    },
  )
  .delete('/company/logo', access({ kind: 'workspace', permission: 'manage' }), async (c) =>
    c.json(companyProfileSchema.parse(await removeCompanyLogo(c.get('ctx')))),
  )
  .get('/bank-details', access({ kind: 'workspace', permission: 'read' }), async (c) =>
    c.json(companyBankDetailsResponseSchema.parse(await getBankDetails(c.get('ctx')))),
  )
  .post(
    '/bank-details',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('json', companyBankDetailRequestSchema),
    async (c) => {
      const created = await createBankDetail(c.get('ctx'), c.req.valid('json'));
      return c.json(companyBankDetailSchema.parse(created), 201);
    },
  )
  .patch(
    '/bank-details/:id',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    validate('json', companyBankDetailRequestSchema),
    async (c) => {
      const updated = await changeBankDetail(
        c.get('ctx'),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(companyBankDetailSchema.parse(updated));
    },
  )
  .delete(
    '/bank-details/:id',
    access({ kind: 'workspace', permission: 'manage' }),
    validate('param', idParam),
    async (c) => {
      await removeBankDetail(c.get('ctx'), c.req.valid('param').id);
      return c.body(null, 204);
    },
  );
