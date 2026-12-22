// The module registry: one entry per business module (docs/architecture.md §4).
// A new module is a new folder plus ONE line here, e.g.
//   import { contactsModule } from './contacts/module.ts';
//   export const modules = [contactsModule] as const satisfies readonly DefinedModule[];
// API (routes), worker (handlers, jobs) and the typed client (AppType) all read this list.
import { settingsModule } from './settings/module.ts';
import {
  exportSourcesOf,
  secretHoldersOf,
  workItemSources,
  type DefinedModule,
} from '../kernel/registry/registry.ts';
import type { ExportSource, SecretHolder } from '../kernel/index.ts';
import { mcpModule } from '../mcp/module.ts';
import { apiAccessModule } from './api-access/module.ts';
import { allocationModule } from './allocation/module.ts';
import { assetsModule } from './assets/module.ts';
import { bankingModule } from './banking/module.ts';
import { catalogModule } from './catalog/module.ts';
import { categoriesModule } from './categories/module.ts';
import { contactsModule } from './contacts/module.ts';
import { createDashboardModule } from './dashboard/module.ts';
import { deliveryModule } from './delivery/module.ts';
import { createDigestModule } from './digest/module.ts';
import { inboxModule } from './inbox/module.ts';
import { creditNotesModule } from './credit-notes/module.ts';
import { invoicesModule } from './invoices/module.ts';
import { offersModule } from './offers/module.ts';
import { dunningModule } from './dunning/module.ts';
import { createExportModule } from './export/module.ts';
import { sourcesWithKernel } from './export/public.ts';
import { migrationModule } from './migration/module.ts';
import { receiptsModule } from './receipts/module.ts';
import { aiModule } from './ai/module.ts';
import { recurringModule } from './recurring/module.ts';
import { reportsModule } from './reports/module.ts';
import { activitiesModule, searchModule } from './search/module.ts';
import { taxReserveModule } from './tax-reserve/module.ts';

// The brief into one's own mailbox reads the worklist of all modules – its own source included.
const digestModule = createDigestModule(() => workItemSources(featureModules));
// The export reads the tables the modules above announce in their manifests (`exportSources`).
const exportModule = createExportModule(() => exportSourcesOf(featureModules));

const featureModules = [
  contactsModule,
  settingsModule,
  catalogModule,
  categoriesModule,
  invoicesModule,
  bankingModule,
  receiptsModule,
  deliveryModule,
  creditNotesModule,
  aiModule,
  apiAccessModule,
  mcpModule,
  allocationModule,
  recurringModule,
  reportsModule,
  assetsModule,
  searchModule,
  activitiesModule,
  offersModule,
  dunningModule,
  taxReserveModule,
  digestModule,
  inboxModule,
  exportModule,
  migrationModule,
] as const satisfies readonly DefinedModule[];

// The dashboard collects the worklist entries the modules above announce in their manifests
// (`workItems`) – it imports none of them.
export const modules = [
  ...featureModules,
  createDashboardModule(workItemSources(featureModules)),
] as const satisfies readonly DefinedModule[];

/** Every source the full export reads – for the test that no table of a workspace is forgotten. */
export const exportedSources = (): ExportSource[] =>
  sourcesWithKernel(exportSourcesOf(featureModules));

/** Every sealed secret the modules announce – what `reseal` re-seals after a key change. */
export const sealedSecretHolders = (): SecretHolder[] => secretHoldersOf(modules);
