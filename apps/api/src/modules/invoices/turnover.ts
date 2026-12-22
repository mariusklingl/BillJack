// R-KU-06, R-KU-07: the figures the turnover limit is measured with before finalizing.
//
// One figure, one way: the total turnover received in a year is the one of the reports module –
// payments allocated to invoices taxable in Germany, on the day they came in (write-offs and
// discounts are no payment and do not count). The overview shows the same function
// (`reports.turnoverOfYears`), so check and overview can never differ.
//
// The reports module reads this module (`invoices/public.ts`). A static import would close the
// cycle invoices → reports → invoices; the module is therefore loaded when the figure is needed.
import type { Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';

export interface LimitTurnover {
  /** R-KU-06: received in `year`. */
  readonly receivedCents: number;
  /** R-KU-06: received in the year before. */
  readonly previousYearCents: number;
  /** R-KU-07: every open receivable taxable in Germany, whatever its invoice date. */
  readonly openCents: number;
}

export async function limitTurnover(ctx: Ctx, year: number): Promise<LimitTurnover> {
  const reports = await import('../reports/public.ts');
  const { currentCents, previousCents } = await reports.turnoverOfYears(ctx, year);
  return {
    receivedCents: currentCents,
    previousYearCents: previousCents,
    openCents: await repo.openReceivablesCents(ctx),
  };
}
