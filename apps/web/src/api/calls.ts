// One function per kernel route the interface uses. Each checks the answer against the schema
// of packages/contracts and throws an ApiError on failure. A module keeps the calls of its own
// routes in `modules/<name>/api.ts`, built the same way on `useApiClient()` and `readJson`.
import {
  authStepResponseSchema,
  deviceSessionsResponseSchema,
  invitationPreviewResponseSchema,
  recoveryCodesResponseSchema,
  sessionResponseSchema,
  setupStatusResponseSchema,
  SETUP_TOKEN_HEADER,
  twoFactorSetupResponseSchema,
  type acceptInvitationRequestSchema,
  type changePasswordRequestSchema,
  type reauthRequestSchema,
  type setupRequestSchema,
  type signInRequestSchema,
} from '@billjack/contracts';
import { z } from 'zod';
import type { ApiClient } from './client.ts';
import { readEmpty, readJson } from './read.ts';

type SignInRequest = z.input<typeof signInRequestSchema>;
type ReauthRequest = z.input<typeof reauthRequestSchema>;
type ChangePasswordRequest = z.input<typeof changePasswordRequestSchema>;
type SetupRequest = z.input<typeof setupRequestSchema>;
type AcceptInvitationRequest = z.input<typeof acceptInvitationRequestSchema>;

const acknowledgedSchema = z.object({ status: z.enum(['accepted', 'done']) });

export type Api = ReturnType<typeof createApi>;

export function createApi(client: ApiClient) {
  const v1 = client.api.v1;
  return {
    /** The typed client, for the `api.ts` of a module (see `useApiClient`). */
    client,
    session: {
      get: async () => readJson(await v1.session.$get(), sessionResponseSchema),
      switchWorkspace: async (workspaceId: string) =>
        readJson(
          await v1.session.workspace.$post({ json: { workspaceId } }),
          sessionResponseSchema,
        ),
      devices: async () => readJson(await v1.session.devices.$get(), deviceSessionsResponseSchema),
      endDevice: async (id: string) =>
        readEmpty(await v1.session.devices[':id'].$delete({ param: { id } })),
      signOutEverywhere: async () => readEmpty(await v1.session['sign-out-everywhere'].$post()),
      reauth: async (body: ReauthRequest) =>
        readEmpty(await v1.session.reauth.$post({ json: body })),
      changePassword: async (body: ChangePasswordRequest) =>
        readEmpty(await v1.session.password.$post({ json: body })),
      renewRecoveryCodes: async (password: string) =>
        readJson(
          await v1.session['two-factor']['recovery-codes'].$post({ json: { password } }),
          recoveryCodesResponseSchema,
        ),
    },
    auth: {
      signIn: async (body: SignInRequest) =>
        readJson(await v1.auth['sign-in'].$post({ json: body }), authStepResponseSchema),
      submitCode: async (code: string) =>
        readJson(
          await v1.auth['sign-in']['two-factor'].$post({ json: { code } }),
          authStepResponseSchema,
        ),
      submitRecoveryCode: async (code: string) =>
        readJson(
          await v1.auth['sign-in']['recovery-code'].$post({ json: { code } }),
          authStepResponseSchema,
        ),
      startTwoFactorSetup: async (password: string) =>
        readJson(
          await v1.auth['two-factor'].setup.$post({ json: { password } }),
          twoFactorSetupResponseSchema,
        ),
      confirmTwoFactor: async (code: string) =>
        readJson(
          await v1.auth['two-factor'].confirm.$post({ json: { code } }),
          authStepResponseSchema,
        ),
      signOut: async () => readEmpty(await v1.auth['sign-out'].$post()),
      forgotPassword: async (email: string) =>
        readJson(await v1.auth.password.forgot.$post({ json: { email } }), acknowledgedSchema),
      resetPassword: async (token: string, newPassword: string) =>
        readJson(
          await v1.auth.password.reset.$post({ json: { token, newPassword } }),
          acknowledgedSchema,
        ),
    },
    setup: {
      status: async () => readJson(await v1.setup.$get(), setupStatusResponseSchema),
      run: async (body: SetupRequest, setupToken: string) =>
        readJson(
          await v1.setup.$post({ json: body }, { headers: { [SETUP_TOKEN_HEADER]: setupToken } }),
          authStepResponseSchema,
        ),
    },
    invitations: {
      preview: async (token: string) =>
        readJson(
          await v1.invitations[':token'].$get({ param: { token } }),
          invitationPreviewResponseSchema,
        ),
      accept: async (token: string, body: AcceptInvitationRequest) =>
        readJson(
          await v1.invitations[':token'].accept.$post({ param: { token }, json: body }),
          authStepResponseSchema,
        ),
      join: async (token: string) =>
        readJson(
          await v1.invitations[':token'].join.$post({ param: { token } }),
          sessionResponseSchema,
        ),
    },
  };
}
