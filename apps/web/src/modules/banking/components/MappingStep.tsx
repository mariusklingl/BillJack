// The step "Spalten zuordnen" of a `custom_csv` account: file settings, the
// columns via the library's ColumnMapper, and the first lines read live with the very functions
// the server uses (`@billjack/domain`). Nothing is stored here: "Weiter" hands the confirmed
// mapping to the page, which saves it; it is only enabled when every required field has a column
// and every line shown can be read.
import {
  bankCsvMappingSchema,
  CSV_DATE_FORMATS,
  MAX_CSV_FOOTER_ROWS,
  MAX_CSV_HEADER_ROW,
  type BankCsvMapping,
  type CsvDateFormat,
  type CsvDecimalSeparator,
  type CsvDelimiter,
  type CsvEncoding,
} from '@billjack/contracts';
import {
  columnsOutsideHeader,
  decodeCsvBytes,
  DEFAULT_DEBIT_VALUES,
  detectCsvLayout,
  readMappedRow,
  splitCsvTable,
  suggestFormats,
  suggestMapping,
  type CsvRecord,
  type MappedRowResult,
} from '@billjack/domain';
import { useMemo, useState } from 'react';
import {
  Amount,
  Button,
  ColumnMapper,
  DataTable,
  DataTableLead,
  EmptyState,
  formatDate,
  FormField,
  FormSection,
  Input,
  Select,
  SegmentedControl,
  type ColumnMapperField,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { bankText, problemName } from '../bank.messages.ts';

type AmountKind = 'signed' | 'debit_credit' | 'indicator';
type FileSettings = BankCsvMapping['file'];

const PREVIEW_LINES = 5;

/** The keys of the target fields in the ColumnMapper. */
const F = {
  bookingDate: 'bookingDate',
  valueDate: 'valueDate',
  counterpartyName: 'counterpartyName',
  counterpartyIban: 'counterpartyIban',
  reference: 'reference',
  currency: 'currency',
  amount: 'amount',
  debit: 'debit',
  credit: 'credit',
  indicator: 'indicator',
} as const;

type Columns = Record<string, number[]>;

interface Formats {
  readonly dateFormat: CsvDateFormat;
  readonly decimalSeparator: CsvDecimalSeparator;
  readonly amountKind: AmountKind;
  readonly debitValues: string;
}

interface Table {
  /** `null`: the bytes are not text in this encoding. */
  readonly decoded: boolean;
  /** `null`: no header in the chosen line. */
  readonly header: readonly string[] | null;
  readonly records: readonly CsvRecord[];
}

function tableOf(bytes: Uint8Array, file: FileSettings): Table {
  const text = decodeCsvBytes(bytes, file.encoding);
  if (text === null) return { decoded: false, header: null, records: [] };
  const split = splitCsvTable(text, file);
  return split.ok
    ? { decoded: true, header: split.table.header, records: split.table.records }
    : { decoded: true, header: null, records: [] };
}

const one = (column: number | null): number[] => (column === null ? [] : [column]);

/** Columns and formats proposed for a header and its first lines. */
function suggestion(table: Table): { columns: Columns; formats: Formats } {
  const draft = suggestMapping(table.header ?? []);
  const samples = table.records.slice(0, 20).map((record) => record.fields);
  const amountColumns =
    draft.amount.kind === 'debit_credit'
      ? [draft.amount.debit, draft.amount.credit]
      : [draft.amount.column];
  const formats = suggestFormats(
    samples.map((cells) => (draft.bookingDate === null ? '' : (cells[draft.bookingDate] ?? ''))),
    samples.flatMap((cells) =>
      amountColumns.map((column) => (column === null ? '' : (cells[column] ?? ''))),
    ),
  );
  const amount = draft.amount;
  return {
    columns: {
      [F.bookingDate]: one(draft.bookingDate),
      [F.valueDate]: one(draft.valueDate),
      [F.counterpartyName]: one(draft.counterpartyName),
      [F.counterpartyIban]: one(draft.counterpartyIban),
      [F.reference]: [...draft.reference],
      [F.currency]: one(draft.currency),
      [F.amount]: amount.kind === 'debit_credit' ? [] : one(amount.column),
      [F.debit]: amount.kind === 'debit_credit' ? one(amount.debit) : [],
      [F.credit]: amount.kind === 'debit_credit' ? one(amount.credit) : [],
      [F.indicator]: amount.kind === 'indicator' ? one(amount.indicator) : [],
    },
    formats: {
      ...formats,
      amountKind: amount.kind,
      debitValues: (amount.kind === 'indicator' ? amount.debitValues : DEFAULT_DEBIT_VALUES).join(
        ', ',
      ),
    },
  };
}

function fieldsFor(kind: AmountKind): ColumnMapperField[] {
  const amount: ColumnMapperField[] =
    kind === 'signed'
      ? [{ key: F.amount, label: bankText('fieldAmount'), required: true }]
      : kind === 'debit_credit'
        ? [
            { key: F.debit, label: bankText('fieldDebit'), required: true },
            { key: F.credit, label: bankText('fieldCredit'), required: true },
          ]
        : [
            { key: F.amount, label: bankText('fieldAmount'), required: true },
            { key: F.indicator, label: bankText('fieldIndicator'), required: true },
          ];
  return [
    { key: F.bookingDate, label: bankText('fieldBookingDate'), required: true },
    ...amount,
    { key: F.counterpartyName, label: bankText('fieldCounterparty') },
    { key: F.reference, label: bankText('fieldReference'), multiple: true },
    { key: F.valueDate, label: bankText('fieldValueDate') },
    { key: F.counterpartyIban, label: bankText('fieldIban') },
    { key: F.currency, label: bankText('fieldCurrency') },
  ];
}

const debitValuesOf = (text: string): string[] =>
  text
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');

/** The mapping, or the required fields still without a column. */
function mappingOf(
  file: FileSettings,
  formats: Formats,
  columns: Columns,
  fields: readonly ColumnMapperField[],
): { ok: true; mapping: BankCsvMapping } | { ok: false; missing: ColumnMapperField[] } {
  const missing = fields.filter(
    (field) => field.required && (columns[field.key] ?? []).length === 0,
  );
  if (missing.length > 0) return { ok: false, missing };
  const single = (key: string): number | null => columns[key]?.[0] ?? null;
  const first = (key: string): number => columns[key]?.[0] ?? 0;
  const amount: BankCsvMapping['amount'] =
    formats.amountKind === 'signed'
      ? { kind: 'signed', column: first(F.amount) }
      : formats.amountKind === 'debit_credit'
        ? { kind: 'debit_credit', debit: first(F.debit), credit: first(F.credit) }
        : {
            kind: 'indicator',
            column: first(F.amount),
            indicator: first(F.indicator),
            debitValues: debitValuesOf(formats.debitValues),
          };
  const parsed = bankCsvMappingSchema.safeParse({
    version: 1,
    file,
    dateFormat: formats.dateFormat,
    decimalSeparator: formats.decimalSeparator,
    columns: {
      bookingDate: first(F.bookingDate),
      valueDate: single(F.valueDate),
      counterpartyName: single(F.counterpartyName),
      counterpartyIban: single(F.counterpartyIban),
      reference: columns[F.reference] ?? [],
      currency: single(F.currency),
    },
    amount,
  });
  return parsed.success ? { ok: true, mapping: parsed.data } : { ok: false, missing: [] };
}

type PreviewLine = {
  readonly line: number;
  readonly result: MappedRowResult;
};

const DATE_LABELS: Readonly<Record<CsvDateFormat, string>> = {
  'DD.MM.YYYY': 'TT.MM.JJJJ',
  'DD.MM.YY': 'TT.MM.JJ',
  'YYYY-MM-DD': 'JJJJ-MM-TT',
  'DD/MM/YYYY': 'TT/MM/JJJJ',
};

/** A whole number typed into a field: kept as text until it is valid. */
function NumberField({
  label,
  hint,
  value,
  min,
  max,
  error,
  onValue,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  error?: string | undefined;
  onValue: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const number = /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
  const invalid = !(number >= min && number <= max);
  const shown = invalid ? bankText('mapNumberInvalid', { min, max }) : error;
  return (
    <FormField label={label} hint={hint} {...(shown ? { error: shown } : {})}>
      <Input
        inputMode="numeric"
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = /^\d{1,3}$/.test(next.trim()) ? Number(next.trim()) : Number.NaN;
          if (parsed >= min && parsed <= max) onValue(parsed);
        }}
      />
    </FormField>
  );
}

export function MappingStep({
  bytes,
  busy,
  onBack,
  onConfirm,
}: {
  bytes: Uint8Array;
  busy: boolean;
  onBack: () => void;
  onConfirm: (mapping: BankCsvMapping) => void;
}) {
  const [initial] = useState(() => {
    const layout = detectCsvLayout(bytes);
    const file: FileSettings = {
      delimiter: layout.delimiter,
      encoding: layout.encoding,
      headerRow: layout.headerRow,
      footerRows: layout.footerRows,
    };
    return { file, ...suggestion(tableOf(bytes, file)) };
  });
  const [file, setFile] = useState<FileSettings>(initial.file);
  const [formats, setFormats] = useState<Formats>(initial.formats);
  const [columns, setColumns] = useState<Columns>(initial.columns);

  const table = useMemo(() => tableOf(bytes, file), [bytes, file]);
  const fields = useMemo(() => fieldsFor(formats.amountKind), [formats.amountKind]);
  const header = useMemo(() => table.header ?? [], [table.header]);

  /** A new header (other encoding, delimiter or line): propose its columns and formats anew. */
  const changeLayout = (next: FileSettings) => {
    setFile(next);
    const proposed = suggestion(tableOf(bytes, next));
    setColumns(proposed.columns);
    setFormats(proposed.formats);
  };

  const result = mappingOf(file, formats, columns, fields);
  const mapping =
    result.ok && columnsOutsideHeader(result.mapping, header.length).length === 0
      ? result.mapping
      : null;
  const preview: PreviewLine[] = mapping
    ? table.records.slice(0, PREVIEW_LINES).map((record) => ({
        line: record.line,
        result: record.unterminated
          ? { ok: false, problem: 'column_count', column: null }
          : readMappedRow(record.fields, header.length, mapping),
      }))
    : [];
  const readable = preview.every((line) => line.result.ok || line.result.problem === 'amount_zero');
  const debitValuesMissing =
    formats.amountKind === 'indicator' && debitValuesOf(formats.debitValues).length === 0;
  const ready = mapping !== null && preview.length > 0 && readable && !debitValuesMissing && !busy;

  const errors: Record<string, string> = {};
  if (!result.ok) {
    for (const field of result.missing) {
      errors[field.key] = bankText('fieldMissing', { field: field.label });
    }
  }
  const reason = !table.decoded
    ? bankText('mapEncodingBroken')
    : table.header === null
      ? bankText('mapHeaderMissing')
      : !result.ok && result.missing.length > 0
        ? bankText('mapMissing', { fields: result.missing.map((field) => field.label).join(', ') })
        : mapping !== null && table.records.length === 0
          ? bankText('mapNoRows')
          : mapping !== null && !readable
            ? bankText('mapRowsUnreadable')
            : null;

  const previewColumns = useMemo<readonly DataTableColumn<PreviewLine>[]>(() => {
    const columnName = (column: number | null): string =>
      column === null ? '' : (header[column] ?? '').trim() || String(column + 1);
    return [
      {
        key: 'line',
        header: bankText('colLine'),
        cell: (row) => row.line,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'date',
        header: bankText('colDate'),
        cell: (row) => (row.result.ok ? formatDate(row.result.movement.bookingDate) : '–'),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'name',
        header: bankText('fieldCounterparty'),
        cell: (row) => (
          <DataTableLead primary>
            {row.result.ok ? (row.result.movement.counterpartyName ?? '–') : '–'}
          </DataTableLead>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'reference',
        header: bankText('fieldReference'),
        cell: (row) => (row.result.ok ? (row.result.movement.reference ?? '–') : '–'),
        wrap: 'anywhere',
        stack: 'foot',
      },
      {
        key: 'amount',
        header: bankText('colAmount'),
        cell: (row) =>
          row.result.ok ? <Amount value={row.result.movement.amountCents} sign="always" /> : '–',
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
      {
        key: 'read',
        header: bankText('colRead'),
        cell: (row) =>
          row.result.ok
            ? bankText('readOk')
            : row.result.problem === 'amount_zero'
              ? bankText('readZero')
              : row.result.column === null
                ? bankText('readProblemLine', { problem: problemName(row.result.problem) })
                : bankText('readProblem', {
                    problem: problemName(row.result.problem),
                    column: columnName(row.result.column),
                  }),
        wrap: 'anywhere',
        stack: 'foot',
      },
    ];
  }, [header]);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <p className="m-0 max-w-content-text text-body">{bankText('mapIntro')}</p>

      <FormSection title={bankText('mapFileSection')} columns="2">
        <FormField
          label={bankText('mapEncoding')}
          {...(table.decoded ? {} : { error: bankText('mapEncodingBroken') })}
        >
          <Select
            value={file.encoding}
            options={[
              { value: 'utf-8', label: bankText('mapEncodingUtf8') },
              { value: 'windows-1252', label: bankText('mapEncodingWindows') },
            ]}
            onValueChange={(value) => {
              if (value === 'utf-8' || value === 'windows-1252') {
                changeLayout({ ...file, encoding: value satisfies CsvEncoding });
              }
            }}
          />
        </FormField>
        <FormField label={bankText('mapDelimiter')}>
          <Select
            value={file.delimiter === '\t' ? 'tab' : file.delimiter}
            options={[
              { value: ';', label: bankText('mapDelimiterSemicolon') },
              { value: ',', label: bankText('mapDelimiterComma') },
              { value: 'tab', label: bankText('mapDelimiterTab') },
            ]}
            onValueChange={(value) => {
              const delimiter: CsvDelimiter | null =
                value === 'tab' ? '\t' : value === ';' || value === ',' ? value : null;
              if (delimiter) changeLayout({ ...file, delimiter });
            }}
          />
        </FormField>
        <NumberField
          label={bankText('mapHeaderRow')}
          hint={bankText('mapHeaderRowHint')}
          value={file.headerRow}
          min={1}
          max={MAX_CSV_HEADER_ROW}
          error={table.decoded && table.header === null ? bankText('mapHeaderMissing') : undefined}
          onValue={(headerRow) => {
            changeLayout({ ...file, headerRow });
          }}
        />
        <NumberField
          label={bankText('mapFooterRows')}
          hint={bankText('mapFooterRowsHint')}
          value={file.footerRows}
          min={0}
          max={MAX_CSV_FOOTER_ROWS}
          onValue={(footerRows) => {
            setFile({ ...file, footerRows });
          }}
        />
      </FormSection>

      <FormSection title={bankText('mapFormatSection')} columns="2">
        <FormField label={bankText('mapDateFormat')}>
          <Select
            value={formats.dateFormat}
            options={CSV_DATE_FORMATS.map((format) => ({
              value: format,
              label: DATE_LABELS[format],
            }))}
            onValueChange={(value) => {
              const dateFormat = CSV_DATE_FORMATS.find((format) => format === value);
              if (dateFormat) setFormats({ ...formats, dateFormat });
            }}
          />
        </FormField>
        <FormField label={bankText('mapDecimal')}>
          <Select
            value={formats.decimalSeparator}
            options={[
              { value: ',', label: bankText('mapDecimalComma') },
              { value: '.', label: bankText('mapDecimalPoint') },
            ]}
            onValueChange={(value) => {
              if (value === ',' || value === '.') {
                setFormats({ ...formats, decimalSeparator: value });
              }
            }}
          />
        </FormField>
        <FormField label={bankText('mapAmountKind')} className="col-span-full">
          <SegmentedControl
            aria-label={bankText('mapAmountKind')}
            value={formats.amountKind}
            items={[
              { value: 'signed', label: bankText('mapAmountSigned') },
              { value: 'debit_credit', label: bankText('mapAmountDebitCredit') },
              { value: 'indicator', label: bankText('mapAmountIndicator') },
            ]}
            onValueChange={(value) => {
              if (value === 'signed' || value === 'debit_credit' || value === 'indicator') {
                setFormats({ ...formats, amountKind: value });
              }
            }}
          />
        </FormField>
        {formats.amountKind === 'indicator' ? (
          <FormField
            label={bankText('mapDebitValues')}
            required
            hint={bankText('mapDebitValuesHint')}
            {...(debitValuesMissing ? { error: bankText('mapDebitValuesMissing') } : {})}
          >
            <Input
              value={formats.debitValues}
              maxLength={200}
              onChange={(event) => {
                setFormats({ ...formats, debitValues: event.target.value });
              }}
            />
          </FormField>
        ) : null}
      </FormSection>

      <FormSection title={bankText('mapColumnsSection')}>
        <ColumnMapper
          aria-label={bankText('mapTitle')}
          columns={header}
          fields={fields}
          value={columns}
          onChange={setColumns}
          samples={table.records.slice(0, PREVIEW_LINES).map((record) => record.fields)}
          errors={errors}
        />
      </FormSection>

      <section className="flex flex-col gap-3" aria-label={bankText('mapPreviewSection')}>
        <h2 className="m-0 text-section">{bankText('mapPreviewSection')}</h2>
        {preview.length > 0 ? (
          <DataTable
            label={bankText('mapPreviewTable')}
            columns={previewColumns}
            data={preview}
            getRowId={(row) => String(row.line)}
          />
        ) : (
          <EmptyState kind="first-run" size="inline" title={bankText('mapPreviewEmpty')} />
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={onBack} disabled={busy}>
          {bankText('importBack')}
        </Button>
        <Button
          variant="primary"
          loading={busy}
          disabled={!ready}
          aria-describedby={reason === null ? undefined : 'mapping-reason'}
          onClick={() => {
            if (mapping && ready) onConfirm(mapping);
          }}
        >
          {bankText('mapContinue')}
        </Button>
        {reason === null ? null : (
          <span id="mapping-reason" className="text-meta text-muted">
            {reason}
          </span>
        )}
      </div>
    </div>
  );
}
