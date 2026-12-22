// Building the brief of one person from the worklist: the entries as the person sees them (their
// role decides which sources answer), turned into the fixed mail template.
import type { DigestCadence } from '@billjack/contracts';
import { buildDigestMail, type DigestMail } from '@billjack/domain';
import { instanceUrl, type Ctx, type WorkItemSource } from '../../kernel/index.ts';
import { collectWorkItems } from '../dashboard/public.ts';

export async function digestFor(
  /** A unit of work with the role of the person (their request, or `readingAs` in a job). */
  ctx: Ctx,
  sources: readonly WorkItemSource[],
  setting: { readonly cadence: DigestCadence; readonly withAmounts: boolean },
  options: { readonly probe?: boolean } = {},
): Promise<DigestMail> {
  const items = await collectWorkItems(ctx, sources);
  return buildDigestMail({
    items,
    withAmounts: setting.withAmounts,
    cadence: setting.cadence,
    today: ctx.clock.today(),
    publicUrl: instanceUrl(ctx),
    ...(options.probe === true ? { probe: true } : {}),
  });
}
