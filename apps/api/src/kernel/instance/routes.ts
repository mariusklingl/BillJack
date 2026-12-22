// Routes of the instance administration (`/instance`). For everybody but instance admins they do
// not exist (404, see access()); changes need a fresh re-authentication.
import {
  createWorkspaceRequestSchema,
  createWorkspaceResponseSchema,
  idSchema,
  setDisabledRequestSchema,
} from '@billjack/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Identity } from '../auth/identity.ts';
import { originOf } from '../auth/request-origin.ts';
import type { AppEnv } from '../contract.ts';
import { access } from '../http/access.ts';
import { validate } from '../http/validate.ts';
import {
  createWorkspace,
  instanceOverview,
  setUserDisabled,
  setWorkspaceDisabled,
} from './instance-service.ts';

const idParam = z.object({ id: idSchema });

export function createInstanceRoutes(identity: Identity) {
  const { runtime } = identity;
  return new Hono<AppEnv>()
    .get('/', access({ kind: 'instance' }), async (c) =>
      c.json(await instanceOverview(runtime, c.get('session'))),
    )
    .post(
      '/workspaces',
      access({ kind: 'instance', reauth: true }),
      validate('json', createWorkspaceRequestSchema),
      async (c) => {
        const created = await createWorkspace(
          runtime,
          c.get('session'),
          originOf(c),
          identity.publicOrigin,
          c.req.valid('json'),
        );
        return c.json(createWorkspaceResponseSchema.parse(created), 201);
      },
    )
    .post(
      '/users/:id/disable',
      access({ kind: 'instance', reauth: true }),
      validate('param', idParam),
      validate('json', setDisabledRequestSchema),
      async (c) => {
        await setUserDisabled(
          runtime,
          c.get('session'),
          originOf(c),
          c.req.valid('param').id,
          c.req.valid('json').disabled,
        );
        return c.body(null, 204);
      },
    )
    .post(
      '/workspaces/:id/disable',
      access({ kind: 'instance', reauth: true }),
      validate('param', idParam),
      validate('json', setDisabledRequestSchema),
      async (c) => {
        await setWorkspaceDisabled(
          runtime,
          c.get('session'),
          originOf(c),
          c.req.valid('param').id,
          c.req.valid('json').disabled,
        );
        return c.body(null, 204);
      },
    );
}
