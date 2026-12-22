import { euerSchemaFor } from '@billjack/domain';
import { renderEuerPdf } from '@billjack/pdf';
import { defineModule } from '../../kernel/index.ts';
import { reportRoutes } from './routes.ts';
import type { ReportsDeps } from './service.ts';
import { yearEndItemSource } from './work-items.ts';
import { createReportsExportSource } from './export-source.ts';

export const defaultDeps: ReportsDeps = { renderPdf: renderEuerPdf, schemaFor: euerSchemaFor };

/** The module with its renderer; tests pass one that fails. */
export function createReportsModule(deps: ReportsDeps = defaultDeps) {
  return defineModule({
    exportSources: [createReportsExportSource(deps)],
    name: 'reports',
    routes: reportRoutes(deps),
    workItems: [yearEndItemSource],
  });
}

export const reportsModule = createReportsModule();
