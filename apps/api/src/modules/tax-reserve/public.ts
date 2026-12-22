// What other modules may use from the tax reserve. Reading only: the figures of the card
// "Rücklage" (R-RES-01, R-FRIST-02), e.g. for a later MCP tool or the weekly letter.
import type { TaxReserveOverview } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { overview } from './service.ts';

/** The reserve of the running year; `{ enabled: false }` while it is switched off. */
export function taxReserveOverview(ctx: Ctx): Promise<TaxReserveOverview> {
  return overview(ctx);
}
