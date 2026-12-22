// Old invoices (MIG-04): the list as CSV (picked, mapped and checked like contacts), then the
// original PDFs – matched to the lines by file name – and one request per invoice, because a
// request carries one file. Taken-over invoices are unchangeable; running it again creates
// nothing (a number that exists is "schon da").
import type {
  ImportAnalysis,
  ImportMapping,
  ImportReport,
  LegacyInvoiceRow,
} from '@billjack/contracts';
import { MAX_IMPORT_BYTES } from '@billjack/contracts';
import { useMemo, useState } from 'react';
import { isApiError } from '../../api/index.ts';
import {
  Badge,
  Banner,
  Button,
  DataTable,
  FormSection,
  UploadZone,
  formatDate,
  formatMoney,
  toast,
  type DataTableColumn,
} from '../../ui/index.ts';
import {
  unreadableReason,
  useAnalyze,
  useLegacyInvoice,
  usePreview,
  useRefreshAfterLegacy,
} from './api.ts';
import { ImportMapper } from './ImportMapper.tsx';
import { migrationText, unreadableText } from './migration.messages.ts';
import { Report } from './Report.tsx';

const CSV_ACCEPT: Record<string, string[]> = {
  'text/csv': ['.csv', '.txt'],
  'text/plain': ['.csv', '.txt'],
  'application/vnd.ms-excel': ['.csv'],
};
const PDF_ACCEPT: Record<string, string[]> = { 'application/pdf': ['.pdf'] };
const MAX_PDF_BYTES = 25_000_000;

type Step =
  | { name: 'pick' }
  | { name: 'map'; file: File; bytes: Uint8Array; analysis: ImportAnalysis }
  | { name: 'pdfs'; report: ImportReport };

const normalize = (name: string): string => name.normalize('NFC').trim().toLowerCase();

/** The PDF of a line: by the name in the file, else by `<number>.pdf`. */
export function pdfOf(row: LegacyInvoiceRow, pdfs: readonly File[]): File | null {
  const wanted = [row.pdfName, `${row.number}.pdf`]
    .filter((name): name is string => name !== null)
    .map(normalize);
  return pdfs.find((file) => wanted.includes(normalize(file.name))) ?? null;
}

export function LegacyPanel() {
  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [problem, setProblem] = useState<string | null>(null);
  const analyze = useAnalyze();
  const preview = usePreview();

  const fail = (error: unknown) => {
    if (isApiError(error) && error.code === 'MIGRATION_MAPPING_INVALID') {
      setProblem(migrationText('mappingInvalid'));
      return;
    }
    const reason = unreadableReason(error);
    setProblem(reason === null ? migrationText('analyzeFailedText') : unreadableText(reason));
  };

  return (
    <FormSection
      variant="settings"
      title={migrationText('legacyTitle')}
      description={migrationText('legacyDescription')}
    >
      {problem === null ? null : (
        <Banner variant="inline" tone="critical" title={migrationText('analyzeFailed')}>
          {problem}
        </Banner>
      )}
      {step.name === 'pick' ? (
        // UI-CANDIDATE: UploadZone refusal texts are worded for receipts; a `refusals` prop would let this page word its own.
        <UploadZone
          variant="compact"
          accept={CSV_ACCEPT}
          maxSize={MAX_IMPORT_BYTES}
          hint={migrationText('fileHint')}
          aria-label={migrationText('fileLabel')}
          disabled={analyze.isPending}
          onFiles={(accepted, rejected) => {
            const first = accepted[0];
            if (!first) {
              setProblem(
                rejected[0] && rejected[0].file.size > MAX_IMPORT_BYTES
                  ? migrationText('fileTooLarge')
                  : migrationText('fileNotCsv'),
              );
              return;
            }
            setProblem(null);
            void first.arrayBuffer().then((buffer) => {
              analyze.mutate(
                { file: first, kind: 'legacy_invoices' },
                {
                  onSuccess: (analysis) => {
                    setStep({ name: 'map', file: first, bytes: new Uint8Array(buffer), analysis });
                  },
                  onError: fail,
                },
              );
            });
          }}
        />
      ) : null}
      {step.name === 'map' ? (
        <ImportMapper
          kind="legacy_invoices"
          bytes={step.bytes}
          analysis={step.analysis}
          busy={preview.isPending}
          onBack={() => {
            setStep({ name: 'pick' });
            setProblem(null);
          }}
          onConfirm={(mapping: ImportMapping) => {
            preview.mutate(
              { file: step.file, kind: 'legacy_invoices', mapping },
              {
                onSuccess: (report) => {
                  setStep({ name: 'pdfs', report });
                },
                onError: fail,
              },
            );
          }}
        />
      ) : null}
      {step.name === 'pdfs' ? (
        <PdfStep
          report={step.report}
          onBack={() => {
            setStep({ name: 'pick' });
          }}
        />
      ) : null}
    </FormSection>
  );
}

type RowState = 'waiting' | 'created' | 'duplicate' | 'failed';

function PdfStep({ report, onBack }: { report: ImportReport; onBack: () => void }) {
  const [pdfs, setPdfs] = useState<File[]>([]);
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ created: number; duplicates: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const take = useLegacyInvoice();
  const refresh = useRefreshAfterLegacy();
  const rows = report.legacyRows;
  const matched = rows.filter((row) => pdfOf(row, pdfs) !== null).length;

  const run = async () => {
    setBusy(true);
    setProblem(null);
    let created = 0;
    let duplicates = 0;
    for (const row of rows) {
      const pdf = pdfOf(row, pdfs);
      if (pdf === null) {
        setProblem(migrationText('legacyNotPdf', { number: row.number }));
        break;
      }
      try {
        const result = await take.mutateAsync({ row, pdf });
        if (result.outcome === 'created') created += 1;
        else duplicates += 1;
        setStates((current) => ({ ...current, [row.number]: result.outcome }));
      } catch (error) {
        setStates((current) => ({ ...current, [row.number]: 'failed' }));
        setProblem(
          isApiError(error) && error.code === 'COMPANY_INCOMPLETE'
            ? migrationText('legacyNeedsCompany')
            : migrationText('legacyRowFailed', { number: row.number }),
        );
        setBusy(false);
        await refresh();
        return;
      }
    }
    setBusy(false);
    setDone({ created, duplicates });
    await refresh();
    toast({
      tone: 'positive',
      title: migrationText('imported'),
      description: migrationText('legacyDone', { created, duplicates }),
    });
  };

  const columns = useMemo<DataTableColumn<LegacyInvoiceRow>[]>(
    () => [
      {
        key: 'number',
        header: migrationText('colNumber'),
        cell: (row) => row.number,
        nowrap: true,
      },
      {
        key: 'date',
        header: migrationText('colInvoiceDate'),
        cell: (row) => formatDate(row.invoiceDate),
        nowrap: true,
      },
      {
        key: 'gross',
        header: migrationText('colGross'),
        cell: (row) => formatMoney(row.grossCents),
        align: 'end',
        nowrap: true,
      },
      {
        key: 'open',
        header: migrationText('colOpen'),
        cell: (row) => formatMoney(row.openCents),
        align: 'end',
        nowrap: true,
      },
      {
        key: 'pdf',
        header: migrationText('colPdf'),
        cell: (row) => {
          const state = states[row.number];
          const found = pdfOf(row, pdfs) !== null;
          return (
            <Badge
              tone={
                state === 'failed' ? 'critical' : state ? 'positive' : found ? 'positive' : 'muted'
              }
              variant="plain"
            >
              {state === 'created'
                ? migrationText('outcomeCreate')
                : state === 'duplicate'
                  ? migrationText('outcomeDuplicate')
                  : state === 'failed'
                    ? migrationText('outcomeInvalid')
                    : found
                      ? migrationText('pdfOk')
                      : migrationText('pdfMissing')}
            </Badge>
          );
        },
        nowrap: true,
      },
    ],
    [pdfs, states],
  );

  return (
    <div className="flex flex-col gap-4">
      <Report report={report} />
      {rows.length === 0 ? (
        <span className="text-body text-muted">{migrationText('nothingToCreate')}</span>
      ) : (
        <>
          <h3 className="text-section m-0">{migrationText('pdfTitle')}</h3>
          <UploadZone
            variant="zone"
            accept={PDF_ACCEPT}
            maxSize={MAX_PDF_BYTES}
            hint={migrationText('pdfHint')}
            aria-label={migrationText('legacyUploadLabel')}
            disabled={busy}
            onFiles={(accepted) => {
              setPdfs((current) => [
                ...current.filter((file) => !accepted.some((next) => next.name === file.name)),
                ...accepted,
              ]);
            }}
          />
          <p className="m-0 text-body">
            {migrationText('pdfMatched', { matched, total: rows.length })}
          </p>
          <DataTable
            label={migrationText('legacyTitle')}
            columns={columns}
            data={rows}
            getRowId={(row) => row.number}
            density="compact"
            state={{ kind: 'ready' }}
          />
        </>
      )}
      {problem === null ? null : (
        <Banner variant="inline" tone="critical" title={migrationText('importFailed')}>
          {problem}
        </Banner>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={onBack} disabled={busy}>
          {migrationText('back')}
        </Button>
        {rows.length === 0 || done !== null ? null : (
          <Button
            variant="primary"
            loading={busy}
            disabled={matched !== rows.length}
            onClick={() => {
              void run();
            }}
          >
            {migrationText('legacyImport')}
          </Button>
        )}
      </div>
    </div>
  );
}
