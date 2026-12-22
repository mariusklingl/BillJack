// Contacts or products from a CSV file (MIG-01, MIG-02): pick the file → the server proposes a
// mapping → the person checks it → dry run (nothing is written) → import. The file stays in the
// browser's memory for the three calls and is dropped afterwards.
import type { ImportAnalysis, ImportMapping, ImportReport } from '@billjack/contracts';
import { MAX_IMPORT_BYTES } from '@billjack/contracts';
import { useState } from 'react';
import { isApiError } from '../../api/index.ts';
import { Banner, Button, FormSection, UploadZone, toast } from '../../ui/index.ts';
import { useAnalyze, useImport, usePreview, unreadableReason } from './api.ts';
import { ImportMapper } from './ImportMapper.tsx';
import { migrationText, unreadableText } from './migration.messages.ts';
import { Report } from './Report.tsx';

const CSV_ACCEPT: Record<string, string[]> = {
  'text/csv': ['.csv', '.txt'],
  'text/plain': ['.csv', '.txt'],
  'application/vnd.ms-excel': ['.csv'],
};

type Step =
  | { name: 'pick' }
  | { name: 'map'; file: File; bytes: Uint8Array; analysis: ImportAnalysis }
  | {
      name: 'report';
      file: File;
      bytes: Uint8Array;
      analysis: ImportAnalysis;
      mapping: ImportMapping;
      report: ImportReport;
      imported: boolean;
    };

export function CsvImportPanel({ kind }: { kind: 'contacts' | 'products' }) {
  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [problem, setProblem] = useState<string | null>(null);
  const analyze = useAnalyze();
  const preview = usePreview();
  const run = useImport();
  const title = migrationText(kind === 'contacts' ? 'contactsTitle' : 'productsTitle');
  const description = migrationText(
    kind === 'contacts' ? 'contactsDescription' : 'productsDescription',
  );

  const pick = async (file: File) => {
    setProblem(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    analyze.mutate(
      { file, kind },
      {
        onSuccess: (analysis) => {
          setStep({ name: 'map', file, bytes, analysis });
        },
        onError: (error) => {
          const reason = unreadableReason(error);
          setProblem(reason === null ? migrationText('analyzeFailedText') : unreadableText(reason));
        },
      },
    );
  };

  const toPreview = (current: Extract<Step, { name: 'map' }>, mapping: ImportMapping) => {
    preview.mutate(
      { file: current.file, kind, mapping },
      {
        onSuccess: (report) => {
          setStep({ ...current, name: 'report', mapping, report, imported: false });
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'MIGRATION_MAPPING_INVALID') {
            setProblem(migrationText('mappingInvalid'));
            return;
          }
          const reason = unreadableReason(error);
          setProblem(reason === null ? migrationText('analyzeFailedText') : unreadableText(reason));
        },
      },
    );
  };

  const doImport = (current: Extract<Step, { name: 'report' }>) => {
    run.mutate(
      { file: current.file, kind, mapping: current.mapping },
      {
        onSuccess: (report) => {
          setStep({ ...current, report, imported: true });
          toast({
            tone: 'positive',
            title: migrationText('imported'),
            description: migrationText('importedText', { count: report.totals.create }),
          });
        },
        onError: () => {
          toast({
            tone: 'critical',
            title: migrationText('importFailed'),
            description: migrationText('importFailedText'),
          });
        },
      },
    );
  };

  return (
    <FormSection variant="settings" title={title} description={description}>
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
            if (first) {
              void pick(first);
              return;
            }
            const refused = rejected[0]?.file;
            setProblem(
              refused && refused.size > MAX_IMPORT_BYTES
                ? migrationText('fileTooLarge')
                : migrationText('fileNotCsv'),
            );
          }}
        />
      ) : null}
      {step.name === 'map' ? (
        <ImportMapper
          kind={kind}
          bytes={step.bytes}
          analysis={step.analysis}
          busy={preview.isPending}
          onBack={() => {
            setStep({ name: 'pick' });
            setProblem(null);
          }}
          onConfirm={(mapping) => {
            toPreview(step, mapping);
          }}
        />
      ) : null}
      {step.name === 'report' ? (
        <div className="flex flex-col gap-4">
          <Report report={step.report} />
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setStep({ name: 'pick' });
                setProblem(null);
              }}
            >
              {migrationText('back')}
            </Button>
            {step.imported ? null : step.report.totals.create === 0 ? (
              <span className="text-body text-muted">{migrationText('nothingToCreate')}</span>
            ) : (
              <Button
                variant="primary"
                loading={run.isPending}
                onClick={() => {
                  doImport(step);
                }}
              >
                {migrationText('import')}
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </FormSection>
  );
}
