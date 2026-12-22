// Import a bank statement (SCR-41) in three steps: choose the file, read the preview, see the
// result. The preview writes nothing; the file is sent again with its checksum on confirmation.
// The account's import format decides what is expected (N26-CSV, CAMT.053 or a CSV with the
// account's own column mapping); the server tells by the content what a file is.
// A `custom_csv` account gets a fourth step, "Spalten zuordnen": when it has
// no mapping yet, when the stored one no longer fits the file's header, or on `?remap=1` from the
// account settings. The mapping is stored only when the person confirms it.
import {
  importFormatMismatchErrorDetailsSchema,
  importRowUnreadableErrorDetailsSchema,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  type BankCsvMapping,
  type BankImport,
  type ImportFormatMismatchErrorDetails,
  type ImportPreview,
  type ImportProfile,
  type PaymentAccount,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { History } from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiErrorNotice, type ErrorNotice } from '../../forms/index.ts';
import { isApiError, useApiClient } from '../../api/index.ts';
import {
  Amount,
  Banner,
  Button,
  DataTable,
  DataTableLead,
  EmptyState,
  formatDate,
  formatMoney,
  FormField,
  KeyValueList,
  PageHeader,
  PageHeaderAside,
  Select,
  StatTile,
  StatTileRow,
  Steps,
  UploadZone,
  type DataTableColumn,
  type UploadFile,
} from '../../ui/index.ts';
import {
  accountsOptions,
  HeaderMismatchError,
  importMappingOptions,
  useConfirmImport,
  usePreviewImport,
  useSaveMapping,
} from './api.ts';
import { bankText, problemName, problemText, TYPE_TEXT } from './bank.messages.ts';
import { ImportsTable } from './components/ImportsTable.tsx';
import { MappingStep } from './components/MappingStep.tsx';
import { readListSearch, readRemap } from './search-params.ts';

type Step = 'pick' | 'map' | 'preview' | 'result';
type NewRow = ImportPreview['newRows'][number];
type InvalidRow = ImportPreview['invalidRows'][number];

// Both kinds are taken; the server judges the content and names a file of the wrong format.
const FILE_ACCEPT: Record<string, string[]> = {
  'text/csv': ['.csv'],
  'application/vnd.ms-excel': ['.csv'],
  'text/plain': ['.csv'],
  'application/xml': ['.xml'],
  'text/xml': ['.xml'],
};

const isCamt = (profile: ImportProfile | null | undefined): boolean => profile === 'camt053';
const isCustom = (profile: ImportProfile | null | undefined): boolean => profile === 'custom_csv';

const FORMAT_NAME = {
  n26_csv: 'importFormatN26',
  camt053: 'importFormatCamt',
  custom_csv: 'importFormatCustom',
} as const satisfies Record<
  ImportProfile,
  'importFormatN26' | 'importFormatCamt' | 'importFormatCustom'
>;

/** A line of the file the server could not read: where, and why – never the cell itself. */
function rowNotice(details: unknown): ErrorNotice | null {
  const parsed = importRowUnreadableErrorDetailsSchema.safeParse(details);
  if (!parsed.success) return null;
  const { line, column, columnName, problem } = parsed.data;
  const name = columnName ?? (column === null ? null : String(column));
  return {
    title: bankText('rowUnreadableTitle', { line }),
    text:
      name === null
        ? bankText('rowUnreadableTextLine', { problem: problemName(problem) })
        : bankText('rowUnreadableText', { problem: problemName(problem), column: name }),
  };
}

async function bytesOf(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

function mismatchNotice(details: ImportFormatMismatchErrorDetails): ErrorNotice {
  return {
    title: bankText('formatMismatchTitle'),
    text: bankText('formatMismatchText', {
      expected: bankText(FORMAT_NAME[details.expected]),
      found: bankText(details.found === 'csv' ? 'formatNameCsv' : 'formatNameCamt'),
    }),
  };
}

const isImportable = (account: PaymentAccount) =>
  account.kind === 'bank' && account.importProfile !== null && account.archivedAt === null;

export function ImportPage() {
  const client = useApiClient();
  const navigate = useNavigate();
  const rawSearch: Record<string, unknown> = useSearch({ strict: false });
  const search = readListSearch(rawSearch);
  const remapAsked = readRemap(rawSearch);
  const accountsQuery = useQuery(accountsOptions(client));
  const accounts = useMemo(
    () => accountsQuery.data?.accounts.filter(isImportable) ?? [],
    [accountsQuery.data],
  );

  const [step, setStep] = useState<Step>('pick');
  const [accountId, setAccountId] = useState<string | null>(search.account);
  const [file, setFile] = useState<File | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<BankImport | null>(null);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [mismatch, setMismatch] = useState<HeaderMismatchError | null>(null);
  /** Lines of `possiblyExisting` chosen to be taken over after all. */
  const [included, setIncluded] = useState<string[]>([]);
  /** The bytes of the chosen file, read for the mapping step. */
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const previewImport = usePreviewImport();
  const confirmImport = useConfirmImport();
  const saveMapping = useSaveMapping();

  const account = accounts.find((item) => item.id === accountId) ?? accounts[0];
  const custom = isCustom(account?.importProfile);
  const mappingQuery = useQuery({
    ...importMappingOptions(client, account?.id ?? ''),
    enabled: account !== undefined && custom,
  });
  /** Whether the next file goes through the mapping step first. */
  const needsMapping = custom && (remapAsked || mappingQuery.data?.mapping === null);

  const fail = (error: unknown) => {
    setMismatch(null);
    if (isApiError(error) && error.code === 'BANK_IMPORT_MAPPING_MISSING' && file) {
      // Someone else's mapping vanished meanwhile – or there never was one: map now.
      void openMapping(file);
      return;
    }
    if (error instanceof HeaderMismatchError) {
      setMismatch(error);
      setNotice(null);
      return;
    }
    if (isApiError(error)) {
      if (error.code === 'BANK_IMPORT_ROW_UNREADABLE') {
        const row = rowNotice(error.details);
        if (row) {
          setNotice(row);
          return;
        }
      }
      if (error.code === 'BANK_IMPORT_FORMAT_MISMATCH') {
        const details = importFormatMismatchErrorDetailsSchema.safeParse(error.details);
        if (details.success) {
          setNotice(mismatchNotice(details.data));
          return;
        }
      }
      const known: Record<string, ErrorNotice> = {
        BANK_IMPORT_ARCHIVE: { title: bankText('archiveTitle'), text: bankText('archiveText') },
        BANK_IMPORT_FORMAT_UNSUPPORTED: {
          title: bankText('formatUnsupportedTitle'),
          text: bankText('formatUnsupportedText'),
        },
        BANK_IMPORT_XML_INVALID: {
          title: bankText('xmlInvalidTitle'),
          text: bankText('xmlInvalidText'),
        },
        BANK_IMPORT_ACCOUNT_MISMATCH: {
          title: bankText('accountMismatchTitle'),
          text: bankText('accountMismatchText'),
        },
        BANK_IMPORT_CURRENCY_UNSUPPORTED: {
          title: bankText('currencyTitle'),
          text: bankText('currencyText'),
        },
        BANK_IMPORT_UNREADABLE: {
          title: bankText('unreadableTitle'),
          text: bankText(custom ? 'unreadableTextCustom' : 'unreadableText'),
        },
        BANK_IMPORT_MAPPING_MISSING: {
          title: bankText('mappingMissingTitle'),
          text: bankText('mappingMissingText'),
        },
        BANK_IMPORT_TOO_MANY_ROWS: {
          title: bankText('tooManyRowsTitle'),
          text: bankText('tooManyRowsText', { max: MAX_IMPORT_ROWS.toLocaleString('de-DE') }),
        },
        UNSUPPORTED_FILE_TYPE: { title: bankText('markupTitle'), text: bankText('markupText') },
        PAYLOAD_TOO_LARGE: {
          title: bankText('fileTooLargeTitle'),
          text: bankText('importFileTooLarge'),
        },
        BANK_ACCOUNT_NOT_IMPORTABLE: { title: bankText('accountNotImportableTitle') },
        BANK_IMPORT_FILE_CHANGED: {
          title: bankText('fileChangedTitle'),
          text: bankText('fileChangedText'),
        },
      };
      setNotice(known[error.code] ?? apiErrorNotice(error));
      return;
    }
    setNotice({ title: bankText('importFailedTitle'), text: bankText('importFailedText') });
  };

  /** Reads the file in the browser and shows the mapping step; nothing is sent. */
  const openMapping = async (chosen: File) => {
    try {
      setBytes(await bytesOf(chosen));
      setNotice(null);
      setMismatch(null);
      setStep('map');
    } catch {
      setNotice({ title: bankText('importFailedTitle'), text: bankText('importFailedText') });
    }
  };

  const readPreview = async () => {
    if (!file || !account) {
      setFileProblem(bankText('importChooseFile'));
      return;
    }
    setNotice(null);
    setMismatch(null);
    if (needsMapping) {
      await openMapping(file);
      return;
    }
    try {
      setPreview(await previewImport.mutateAsync({ file, accountId: account.id }));
      setIncluded([]);
      setStep('preview');
    } catch (error) {
      fail(error);
    }
  };

  /** Stores the confirmed mapping (the server reads the whole file with it) and shows the preview. */
  const saveAndPreview = async (mapping: BankCsvMapping) => {
    if (!file || !account) return;
    setNotice(null);
    try {
      await saveMapping.mutateAsync({ file, accountId: account.id, mapping });
      setPreview(await previewImport.mutateAsync({ file, accountId: account.id }));
      setIncluded([]);
      setStep('preview');
      if (remapAsked) {
        void navigate({ to: '/bank/import', search: { account: account.id }, replace: true });
      }
    } catch (error) {
      fail(error);
    }
  };

  const confirm = async () => {
    if (!file || !account || !preview) return;
    setNotice(null);
    try {
      setDone(
        await confirmImport.mutateAsync({
          file,
          accountId: account.id,
          sha256: preview.sha256,
          include: included.map(Number),
        }),
      );
      setStep('result');
    } catch (error) {
      fail(error);
    }
  };

  const reset = () => {
    setStep('pick');
    setFile(null);
    setPreview(null);
    setDone(null);
    setNotice(null);
    setMismatch(null);
    setFileProblem(null);
    setIncluded([]);
    setBytes(null);
  };

  const files: UploadFile[] = file
    ? [
        {
          id: 'file',
          name: file.name,
          size: file.size,
          state: 'done',
          reason: bankText('importFileReady'),
        },
      ]
    : [];

  const later = step === 'preview' || step === 'result';
  const steps = (
    <Steps
      aria-label={bankText('stepsLabel')}
      items={[
        { label: bankText('step1'), state: step === 'pick' ? 'current' : 'done' },
        ...(custom
          ? [
              {
                label: bankText('stepMapOf4'),
                state:
                  step === 'map'
                    ? ('current' as const)
                    : later
                      ? ('done' as const)
                      : ('todo' as const),
              },
            ]
          : []),
        {
          label: bankText(custom ? 'stepPreviewOf4' : 'step2'),
          state: step === 'preview' ? 'current' : step === 'result' ? 'done' : 'todo',
        },
        {
          label: bankText(custom ? 'stepResultOf4' : 'step3'),
          state: step === 'result' ? 'current' : 'todo',
        },
      ]}
    />
  );

  const header = (
    <PageHeader
      title={bankText('importTitle')}
      aside={
        <PageHeaderAside
          actions={
            <Button
              variant="secondary"
              icon={History}
              onClick={() => {
                void navigate({ to: '/bank/imports' });
              }}
            >
              {bankText('historyLink')}
            </Button>
          }
        />
      }
    />
  );

  const banners = (
    <>
      {mismatch && custom ? (
        <Banner
          variant="inline"
          tone="critical"
          title={bankText('headerChangedTitle')}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (file) void openMapping(file);
              }}
            >
              {bankText('mappingRedo')}
            </Button>
          }
        >
          {bankText('headerChangedText', {
            found:
              mismatch.found.length === 0 ? bankText('headerEmpty') : mismatch.found.join(', '),
            expected: mismatch.expected.join(', '),
          })}
        </Banner>
      ) : null}
      {mismatch && !custom ? (
        <Banner variant="inline" tone="critical" title={bankText('wrongFormatTitle')}>
          {bankText('wrongFormatText', { format: bankText('importFormatN26') })}{' '}
          {bankText('wrongFormatHeader', {
            format: bankText('importFormatN26'),
            found:
              mismatch.found.length === 0 ? bankText('headerEmpty') : mismatch.found.join(', '),
            expected: mismatch.expected.join(', '),
          })}
        </Banner>
      ) : null}
      {notice ? (
        <Banner variant="inline" tone="critical" title={notice.title}>
          {notice.text}
        </Banner>
      ) : null}
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {header}
      {steps}
      {banners}
      {step === 'pick' ? (
        accountsQuery.isSuccess && accounts.length === 0 ? (
          <EmptyState
            kind="first-run"
            title={bankText('importNoBankAccountTitle')}
            description={bankText('importNoBankAccountText')}
            actions={
              <Button
                variant="primary"
                onClick={() => {
                  void navigate({ to: '/bank' });
                }}
              >
                {bankText('historyBack')}
              </Button>
            }
          />
        ) : (
          <PickStep
            accounts={accounts}
            account={account}
            files={files}
            problem={fileProblem}
            busy={previewImport.isPending}
            mappingMissing={needsMapping}
            onAccount={(id) => {
              setAccountId(id);
            }}
            onFile={(next) => {
              setFile(next);
              setFileProblem(null);
              setMismatch(null);
              setNotice(null);
            }}
            onProblem={setFileProblem}
            onSubmit={() => {
              void readPreview();
            }}
            onCancel={() => {
              void navigate({ to: '/bank' });
            }}
          />
        )
      ) : null}
      {step === 'map' && bytes ? (
        <MappingStep
          bytes={bytes}
          busy={saveMapping.isPending || previewImport.isPending}
          onBack={() => {
            setStep('pick');
            setNotice(null);
          }}
          onConfirm={(mapping) => {
            void saveAndPreview(mapping);
          }}
        />
      ) : null}
      {step === 'preview' && preview ? (
        <PreviewStep
          preview={preview}
          included={included}
          onIncluded={setIncluded}
          busy={confirmImport.isPending}
          onBack={() => {
            setStep('pick');
            setPreview(null);
          }}
          onConfirm={() => {
            void confirm();
          }}
        />
      ) : null}
      {step === 'result' && done && account ? (
        <ResultStep
          done={done}
          account={account}
          before={preview?.balanceBeforeCents ?? 0}
          onView={() => {
            void navigate({ to: '/bank', search: { account: account.id } });
          }}
          onAgain={reset}
        />
      ) : null}
    </div>
  );
}

function PickStep({
  accounts,
  account,
  files,
  problem,
  busy,
  mappingMissing,
  onAccount,
  onFile,
  onProblem,
  onSubmit,
  onCancel,
}: {
  accounts: readonly PaymentAccount[];
  account: PaymentAccount | undefined;
  files: readonly UploadFile[];
  problem: string | null;
  busy: boolean;
  /** A `custom_csv` account whose next file is mapped first. */
  mappingMissing: boolean;
  onAccount: (id: string) => void;
  onFile: (file: File | null) => void;
  onProblem: (message: string | null) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid max-w-content-text grid-cols-1 gap-4">
        <FormField label={bankText('importAccount')}>
          <Select
            value={account?.id ?? ''}
            onValueChange={onAccount}
            options={accounts.map((item) => ({ value: item.id, label: item.name }))}
          />
        </FormField>
        <KeyValueList
          items={[
            isCamt(account?.importProfile)
              ? {
                  label: bankText('importFormat'),
                  value: bankText('importFormatCamt'),
                  sub: bankText('importFormatCamtDetail'),
                }
              : isCustom(account?.importProfile)
                ? {
                    label: bankText('importFormat'),
                    value: bankText('importFormatCustom'),
                    sub: bankText(
                      mappingMissing ? 'importFormatCustomFirst' : 'importFormatCustomDetail',
                    ),
                  }
                : {
                    label: bankText('importFormat'),
                    value: bankText('importFormatN26'),
                    sub: bankText('importFormatDetail'),
                  },
          ]}
        />
        <FormField label={bankText('importFile')} {...(problem ? { error: problem } : {})}>
          {/* UI-CANDIDATE: UploadZone refusal texts are worded for receipts (PDF, JPG, PNG); the import page replaces them, a `refusals` prop would do it. */}
          <UploadZone
            variant="compact"
            accept={FILE_ACCEPT}
            maxSize={MAX_IMPORT_BYTES}
            hint={bankText(isCamt(account?.importProfile) ? 'importHintCamt' : 'importHint')}
            files={files}
            onFiles={(accepted, rejected) => {
              const first = accepted[0];
              if (first) {
                onFile(first);
                return;
              }
              const refused = rejected[0]?.file;
              onProblem(
                refused && refused.size > MAX_IMPORT_BYTES
                  ? bankText('importFileTooLarge')
                  : bankText(
                      isCamt(account?.importProfile) ? 'importFileNotXml' : 'importFileNotCsv',
                    ),
              );
            }}
            onRemove={() => {
              onFile(null);
            }}
          />
        </FormField>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}>
            {bankText('importCancel')}
          </Button>
          <Button variant="primary" loading={busy} onClick={onSubmit}>
            {bankText('importShowPreview')}
          </Button>
        </div>
      </div>
      <section className="flex flex-col gap-3" aria-label={bankText('recentImports')}>
        <h2 className="m-0 text-section">{bankText('recentImports')}</h2>
        <span className="text-meta text-muted">{bankText('originalKept')}</span>
        <ImportsTable
          accountId={account?.id ?? null}
          limit={5}
          emptyTitle={bankText('recentEmpty')}
          emptyText={bankText('originalKept')}
        />
      </section>
    </div>
  );
}

function PreviewStep({
  preview,
  included,
  onIncluded,
  busy,
  onBack,
  onConfirm,
}: {
  preview: ImportPreview;
  included: readonly string[];
  onIncluded: (lines: string[]) => void;
  busy: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const camt = isCamt(preview.profile);
  const newColumns = useMemo<readonly DataTableColumn<NewRow>[]>(
    () => [
      {
        key: 'date',
        header: bankText('colDate'),
        cell: (row) => formatDate(row.bookingDate),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'name',
        header: bankText('colName'),
        cell: (row) => <DataTableLead primary>{row.counterpartyName ?? '–'}</DataTableLead>,
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'type',
        header: bankText('colType'),
        cell: (row) => bankText(TYPE_TEXT[row.type]),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'amount',
        header: bankText('colAmount'),
        cell: (row) => (
          <Amount
            value={row.amountCents}
            sign="always"
            {...(row.original
              ? { original: { value: row.original.amountCents, currency: row.original.currency } }
              : {})}
          />
        ),
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
    ],
    [],
  );
  const invalidColumns = useMemo<readonly DataTableColumn<InvalidRow>[]>(
    () => [
      {
        key: 'line',
        header: bankText(camt ? 'colEntry' : 'colLine'),
        cell: (row) => row.line,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'problem',
        header: bankText('colProblem'),
        cell: (row) => problemText(row.problem, row.value),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'raw',
        header: bankText('colRaw'),
        cell: (row) => row.raw,
        wrap: 'anywhere',
        stack: 'foot',
      },
    ],
    [camt],
  );

  const count = preview.rowsNew + included.length;
  const statementOnly = count === 0 && preview.statement?.updatesBankBalance === true;
  const confirmLabel = statementOnly
    ? bankText('importConfirmStatement')
    : count === 1
      ? bankText('importConfirmOne')
      : bankText('importConfirm', { count });
  return (
    <div className="flex flex-col gap-6">
      <StatTileRow variant="divided">
        <StatTile
          label={bankText(camt ? 'previewEntries' : 'previewRows')}
          value={String(preview.rowsTotal)}
          sub={preview.fileName}
        />
        <StatTile
          label={bankText('previewNew')}
          value={String(preview.rowsNew)}
          sub={bankText('previewNewSub')}
        />
        <StatTile
          label={bankText('previewDuplicate')}
          value={String(preview.rowsDuplicate)}
          sub={bankText('previewDuplicateSub')}
        />
        <StatTile
          label={bankText('previewInvalid')}
          value={String(preview.rowsInvalid)}
          sub={bankText(preview.rowsInvalid === 0 ? 'previewInvalidNone' : 'previewInvalidSome')}
        />
      </StatTileRow>
      {preview.statement ? <StatementFacts preview={preview} /> : null}
      {preview.statement?.balancesAddUp === false ? (
        <Banner variant="inline" tone="warning" title={bankText('balancesOffTitle')}>
          {bankText('balancesOffText')}
        </Banner>
      ) : null}
      {preview.importedBefore ? (
        <Banner
          variant="inline"
          tone="warning"
          title={bankText('importedBeforeTitle', {
            date: formatDate(preview.importedBefore.importedAt.slice(0, 10)),
          })}
        >
          {bankText('importedBeforeText')}
        </Banner>
      ) : null}
      {preview.backfill ? (
        <Banner
          variant="inline"
          tone="info"
          title={bankText('backfillTitle', {
            count: preview.backfill.count,
            from: formatDate(preview.backfill.from),
            to: formatDate(preview.backfill.to),
          })}
        >
          {bankText('backfillText')}
        </Banner>
      ) : null}

      {preview.rowsNew > 0 ? (
        <section className="flex flex-col gap-3" aria-label={bankText('newRowsLabel')}>
          <h2 className="m-0 text-section">{bankText('newRowsLabel')}</h2>
          <DataTable
            label={bankText('newRowsLabel')}
            columns={newColumns}
            data={preview.newRows}
            getRowId={(row) => String(row.line)}
          />
          {preview.rowsNew > preview.newRows.length ? (
            <span className="text-meta text-muted">
              {bankText('newRowsMore', { shown: preview.newRows.length, total: preview.rowsNew })}
            </span>
          ) : null}
          <span className="text-body">
            {bankText('sumRow', {
              count: preview.rowsNew,
              in: formatMoney(preview.inCents),
              out: formatMoney(preview.outCents),
            })}
          </span>
        </section>
      ) : (
        <EmptyState
          kind="done"
          size="inline"
          title={bankText('importNothingNew')}
          description={bankText('importNothingNewText')}
        />
      )}

      {preview.possiblyExisting ? (
        <section className="flex flex-col gap-3" aria-label={bankText('possiblyTitle')}>
          <h2 className="m-0 text-section">{bankText('possiblyTitle')}</h2>
          <span className="text-meta text-muted">
            {bankText('possiblyText', { date: formatDate(preview.possiblyExisting.through) })}
          </span>
          <DataTable
            label={bankText('possiblyTitle')}
            columns={newColumns}
            data={preview.possiblyExisting.rows}
            getRowId={(row) => String(row.line)}
            selection={{
              mode: 'multiple',
              selectedIds: included,
              onChange: onIncluded,
              rowLabel: (row) =>
                bankText('possiblyRowLabel', {
                  date: formatDate(row.bookingDate),
                  amount: formatMoney(row.amountCents),
                }),
            }}
          />
          {preview.possiblyExisting.count > preview.possiblyExisting.rows.length ? (
            <span className="text-meta text-muted">
              {bankText('possiblyMore', {
                shown: preview.possiblyExisting.rows.length,
                total: preview.possiblyExisting.count,
              })}
            </span>
          ) : null}
          {included.length > 0 ? (
            <span className="text-body">
              {bankText('possiblyChosen', { count: included.length })}
            </span>
          ) : null}
        </section>
      ) : null}

      {preview.rowsInvalid > 0 ? (
        <section className="flex flex-col gap-3" aria-label={bankText('invalidRowsLabel')}>
          <h2 className="m-0 text-section">{bankText('invalidRowsTitle')}</h2>
          <span className="text-meta text-muted">{bankText('invalidRowsText')}</span>
          <DataTable
            label={bankText('invalidRowsLabel')}
            columns={invalidColumns}
            data={preview.invalidRows}
            getRowId={(row) => String(row.line)}
          />
          {preview.rowsInvalid > preview.invalidRows.length ? (
            <span className="text-meta text-muted">
              {bankText('invalidRowsMore', {
                shown: preview.invalidRows.length,
                total: preview.rowsInvalid,
              })}
            </span>
          ) : null}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={onBack} disabled={busy}>
          {bankText('importBack')}
        </Button>
        <Button
          variant="primary"
          shortcut="⌘↵"
          loading={busy}
          disabled={count === 0 && !statementOnly}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
        {/* The balance after is the server's figure for the lines it proposes; it is not
            recomputed here when more lines are chosen. */}
        {preview.rowsNew > 0 && included.length === 0 ? (
          <span className="text-meta text-muted">
            {bankText('importAfterBalance', { balance: formatMoney(preview.balanceAfterCents) })}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** What a CAMT statement says about itself: period, closing balance, skipped and held-back lines. */
function StatementFacts({ preview }: { preview: ImportPreview }) {
  const statement = preview.statement;
  if (!statement) return null;
  const closing = statement.closingBalance;
  return (
    <section className="max-w-content-text" aria-label={bankText('statementLabel')}>
      <KeyValueList
        items={[
          ...(preview.period
            ? [
                {
                  label: bankText('statementPeriod'),
                  value: bankText('previewPeriod', {
                    from: formatDate(preview.period.from),
                    to: formatDate(preview.period.to),
                  }),
                },
              ]
            : []),
          closing
            ? {
                label: bankText('statementClosing'),
                value: bankText('statementClosingValue', {
                  amount: formatMoney(closing.amountCents),
                  date: formatDate(closing.date),
                }),
                sub: bankText(
                  statement.updatesBankBalance ? 'statementClosingStored' : 'statementClosingOlder',
                ),
              }
            : { label: bankText('statementClosing'), value: bankText('statementClosingNone') },
          ...(statement.pendingSkipped > 0
            ? [
                {
                  label: bankText('statementPending'),
                  value: bankText('statementPendingValue', { count: statement.pendingSkipped }),
                },
              ]
            : []),
          ...(preview.possiblyExisting
            ? [
                {
                  label: bankText('statementPossibly'),
                  value: bankText('statementPossiblyValue', {
                    count: preview.possiblyExisting.count,
                  }),
                },
              ]
            : []),
        ]}
      />
    </section>
  );
}

function ResultStep({
  done,
  account,
  before,
  onView,
  onAgain,
}: {
  done: BankImport;
  account: PaymentAccount;
  before: number;
  onView: () => void;
  onAgain: () => void;
}) {
  return (
    <div className="flex max-w-content-text flex-col gap-6">
      <EmptyState
        kind="done"
        size="inline"
        title={
          done.rowsNew === 0
            ? bankText('resultNothing')
            : bankText('resultTitle', { count: done.rowsNew })
        }
        description={bankText('resultText')}
      />
      <KeyValueList
        items={[
          { label: bankText('factAccount'), value: account.name },
          { label: bankText('factFile'), value: done.file.name },
          ...(done.period
            ? [
                {
                  label: bankText('factPeriod'),
                  value: bankText('previewPeriod', {
                    from: formatDate(done.period.from),
                    to: formatDate(done.period.to),
                  }),
                },
              ]
            : []),
          {
            label: bankText('factCreated'),
            value: bankText('factCreatedValue', {
              new: done.rowsNew,
              duplicate: done.rowsDuplicate,
              invalid: done.rowsInvalid,
            }),
          },
          { label: bankText('factIn'), value: <Amount value={done.inCents} sign="always" /> },
          { label: bankText('factOut'), value: <Amount value={done.outCents} sign="always" /> },
          { label: bankText('factBefore'), value: <Amount value={before} /> },
          { label: bankText('factAfter'), value: <Amount value={done.balanceAfterCents} /> },
        ]}
      />
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onAgain}>
          {bankText('resultAgain')}
        </Button>
        <Button variant="primary" onClick={onView}>
          {bankText('resultView')}
        </Button>
      </div>
    </div>
  );
}
