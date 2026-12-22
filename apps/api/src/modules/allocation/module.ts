// Allocation module (ALC-01 … ALC-10): bank lines settle invoices and receipts, are booked on
// categories, released by counter-entries; suggestions, rules, work lists and year locks. Listens
// to imports and manual entries (suggestions) and to finalized receipts (their payment).
import { bankingEvents } from '@billjack/contracts';
import { defineModule, type EventHandler } from '../../kernel/index.ts';
import { consistencyJob } from './consistency.ts';
import { bookPaymentOnFinalize, reversePaymentOnCancel } from './receipt-payment.ts';
import { allocationRoutes } from './routes.ts';
import { refreshSuggestions } from './suggestions.ts';
import {
  ignoredIncomeWorkItems,
  unallocatedTransactionItems,
  unpaidReceiptItems,
} from './work-items.ts';
import { allocationExportSource } from './export-source.ts';

export const suggestOnImport: EventHandler<typeof bankingEvents.BankImported> = {
  name: 'allocation.suggest_on_import',
  event: bankingEvents.BankImported,
  handle: async (ctx, event) => {
    if (event.payload.rowsNew === 0) return;
    await refreshSuggestions(ctx, undefined);
  },
};

export const suggestOnRecorded: EventHandler<typeof bankingEvents.TransactionRecorded> = {
  name: 'allocation.suggest_on_recorded',
  event: bankingEvents.TransactionRecorded,
  handle: async (ctx, event) => {
    await refreshSuggestions(ctx, [event.payload.transactionId]);
  },
};

export const allocationModule = defineModule({
  exportSources: [allocationExportSource],
  name: 'allocation',
  routes: allocationRoutes,
  handlers: [suggestOnImport, suggestOnRecorded, bookPaymentOnFinalize, reversePaymentOnCancel],
  jobs: [consistencyJob],
  workItems: [unallocatedTransactionItems, unpaidReceiptItems, ignoredIncomeWorkItems],
});
