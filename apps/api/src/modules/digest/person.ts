// Who the setting belongs to: the person signed in. A job or an API token has no setting of its
// own – these routes are not reachable with a token, and a job never calls them.
import { forbidden, type Ctx } from '../../kernel/index.ts';

export function personOf(ctx: Ctx): string {
  if (ctx.actor.kind !== 'user') throw forbidden();
  return ctx.actor.userId;
}
