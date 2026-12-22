// The web modules the shell knows. A new module adds one line here (and nothing else in the
// shell). Order does not matter; navigation is sorted by `order` in each manifest.
import { allocationModule } from '../modules/allocation/module.ts';
import { assetsModule } from '../modules/assets/module.ts';
import { bankingModule } from '../modules/banking/module.ts';
import { catalogModule } from '../modules/catalog/module.ts';
import { categoriesModule } from '../modules/categories/module.ts';
import { contactsModule } from '../modules/contacts/module.ts';
import { creditNotesModule } from '../modules/credit-notes/module.ts';
import { dashboardModule } from '../modules/dashboard/public.ts';
import { exportModule } from '../modules/export/module.ts';
import { dunningModule } from '../modules/dunning/module.ts';
import { digestModule } from '../modules/digest/module.ts';
import { inboxModule } from '../modules/inbox/module.ts';
import { invoicesModule } from '../modules/invoices/module.ts';
import type { WebModule } from '../modules/kernel/public.ts';
import { migrationModule } from '../modules/migration/module.ts';
import { offersModule } from '../modules/offers/module.ts';
import { receiptsModule } from '../modules/receipts/module.ts';
import { recurringModule } from '../modules/recurring/module.ts';
import { reportsModule } from '../modules/reports/module.ts';
import { searchModule } from '../modules/search/module.ts';
import { settingsModule } from '../modules/settings/module.ts';
import { taxReserveModule } from '../modules/tax-reserve/module.ts';

export const webModules: readonly WebModule[] = [
  contactsModule,
  settingsModule,
  catalogModule,
  categoriesModule,
  invoicesModule,
  bankingModule,
  creditNotesModule,
  receiptsModule,
  recurringModule,
  reportsModule,
  searchModule,
  allocationModule,
  dashboardModule,
  assetsModule,
  offersModule,
  dunningModule,
  taxReserveModule,
  digestModule,
  inboxModule,
  exportModule,
  migrationModule,
];
