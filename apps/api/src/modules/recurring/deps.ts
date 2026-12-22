// What the recurring module gets from outside: the PDF renderer the invoices module finalizes
// with. Exchangeable, so tests can render quickly or make finalizing fail.
import type { RecurringDeps } from './runner.ts';

export type { RecurringDeps };

/** The invoices module's own renderer. */
export const defaultDeps: RecurringDeps = {};
