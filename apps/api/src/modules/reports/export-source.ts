// What the reports module hands to the export: the closings of the years and,
// for the export of one tax year, the EÜR as PDF and as help for ELSTER.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';
import { euerCsv, euerPdf, type ReportsDeps } from './service.ts';

export function createReportsExportSource(deps: ReportsDeps) {
  return defineExportSource({
    key: 'reports',
    tables: [
      {
        name: 'euer_snapshots',
        table: schema.euerSnapshots,
        year: { column: 'tax_year' },
        files: ['pdf_file_id'],
      },
    ],
    async yearDocuments(ctx, year) {
      const pdf = await euerPdf(ctx, deps, { year });
      const csv = await euerCsv(ctx, deps, { year });
      return [
        { name: `EÜR ${String(year)}.pdf`, mime: 'application/pdf', bytes: pdf.bytes },
        {
          name: `EÜR ${String(year)} ELSTER.csv`,
          mime: 'text/csv',
          bytes: new TextEncoder().encode(csv.text),
        },
      ];
    },
  });
}
