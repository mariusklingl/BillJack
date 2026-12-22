// Drizzle schema: one file per module (`<module>.ts`), re-exported here.
// Tables are added before the code that uses them ("contract first").
// Conventions: docs/conventions.md (Database) and docs/data-model.md §1.
export * from './ai.ts';
export * from './api-access.ts';
export * from './allocation.ts';
export * from './assets.ts';
export * from './banking.ts';
export * from './catalog.ts';
export * from './categories.ts';
export * from './contacts.ts';
export * from './digest.ts';
export * from './identity.ts';
export * from './invoices.ts';
export * from './kernel.ts';
export * from './mail.ts';
export * from './offers.ts';
export * from './dunning.ts';
export * from './receipts.ts';
export * from './recurring.ts';
export * from './reports.ts';
export * from './search.ts';
export * from './settings.ts';
export * from './e-invoices.ts';
export * from './export.ts';
export * from './migration.ts';
export * from './tax-reserve.ts';
export * from './inbox.ts';
