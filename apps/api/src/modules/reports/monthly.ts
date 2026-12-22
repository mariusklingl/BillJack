// The twelve months of a year for the overview (DSH-02): the EÜR totals of every month from ONE
// reading of the year's bookings. Each month is calculated by `calculateEuer` exactly as
// `GET /reports/euer?month=` does it (the gift limit looks at the whole year, R-EUR-10), so the
// months add up to what the EÜR of the year says. Reading only.
import type { EuerTotals } from '@billjack/contracts';
import { calculateEuer, euerSchemaFor, giftTotals, reportPeriodOf } from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import { bookingsOf, categoriesFor, Lookups, type SchemaFor } from './euer.ts';

export async function monthlyTotals(
  ctx: Ctx,
  year: number,
  schemaFor: SchemaFor = euerSchemaFor,
): Promise<EuerTotals[]> {
  const { schema } = schemaFor(year);
  const lookups = new Lookups(ctx);
  await lookups.loadCategories();
  const bookings = await bookingsOf(ctx, lookups, reportPeriodOf({ year }));
  const categories = await categoriesFor(lookups, bookings);
  const gifts = giftTotals(bookings, categories);
  return Array.from({ length: 12 }, (_, index) => {
    const month = reportPeriodOf({ year, month: index + 1 });
    return calculateEuer({
      schema,
      bookings: bookings.filter(
        (booking) => booking.recognizedOn >= month.from && booking.recognizedOn <= month.to,
      ),
      categories,
      giftTotalsByRecipient: gifts,
    }).totals;
  });
}
