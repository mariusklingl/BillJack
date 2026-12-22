// SecretsService for modules: seals and opens secrets bound to the workspace of the `Ctx`.
import type { SecretsService } from '../contract.ts';
import { runtimeOf } from '../ctx/unit-of-work.ts';

export const secrets: SecretsService = {
  seal: (ctx, purpose, plaintext) =>
    Promise.resolve().then(() => runtimeOf(ctx).keyring.seal(ctx.workspaceId, purpose, plaintext)),
  open: (ctx, purpose, sealed) =>
    Promise.resolve().then(() => runtimeOf(ctx).keyring.open(ctx.workspaceId, purpose, sealed)),
};
