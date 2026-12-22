// The step "Spalten zuordnen" of the data takeover: file settings, the
// columns via the library's ColumnMapper (unchanged), the formats. The server proposed layout and
// mapping from the file; a change of the layout reads the header again with the very functions
// the server uses (`@billjack/domain`). Nothing is stored here: "Vorschau" hands the confirmed
// mapping to the panel. It is only enabled when every required field has a column.
import {
  CSV_DATE_FORMATS,
  IMPORT_FIELDS,
  MAX_CSV_FOOTER_ROWS,
  MAX_CSV_HEADER_ROW,
  MULTIPLE_IMPORT_FIELDS,
  REQUIRED_IMPORT_FIELDS,
  type CsvDateFormat,
  type CsvDecimalSeparator,
  type CsvEncoding,
  type CsvImportKind,
  type ImportAnalysis,
  type ImportFileLayout,
  type ImportMapping,
} from '@billjack/contracts';
import { decodeCsvBytes, splitCsvTable } from '@billjack/domain';
import { useMemo, useState } from 'react';
import {
  Button,
  ColumnMapper,
  FormField,
  FormSection,
  Input,
  Select,
  type ColumnMapperField,
} from '../../ui/index.ts';
import { fieldText, migrationText } from './migration.messages.ts';

const SAMPLE_LINES = 5;

const DATE_LABELS: Readonly<Record<CsvDateFormat, string>> = {
  'DD.MM.YYYY': 'TT.MM.JJJJ',
  'DD.MM.YY': 'TT.MM.JJ',
  'YYYY-MM-DD': 'JJJJ-MM-TT',
  'DD/MM/YYYY': 'TT/MM/JJJJ',
};

interface Table {
  readonly decoded: boolean;
  readonly header: readonly string[] | null;
  readonly samples: readonly (readonly string[])[];
}

function tableOf(bytes: Uint8Array, layout: ImportFileLayout): Table {
  const text = decodeCsvBytes(bytes, layout.encoding);
  if (text === null) return { decoded: false, header: null, samples: [] };
  const split = splitCsvTable(text, layout);
  return split.ok
    ? {
        decoded: true,
        header: split.table.header,
        samples: split.table.records.slice(0, SAMPLE_LINES).map((record) => [...record.fields]),
      }
    : { decoded: true, header: null, samples: [] };
}

/** A whole number typed into a field: kept as text until it is valid. */
function NumberField({
  label,
  hint,
  value,
  min,
  max,
  onValue,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  onValue: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const parsed = /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
  const invalid = !(parsed >= min && parsed <= max);
  return (
    <FormField
      label={label}
      hint={hint}
      {...(invalid ? { error: `${String(min)}–${String(max)}` } : {})}
    >
      <Input
        inputMode="numeric"
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const number = /^\d{1,3}$/.test(next.trim()) ? Number(next.trim()) : Number.NaN;
          if (number >= min && number <= max) onValue(number);
        }}
      />
    </FormField>
  );
}

export function ImportMapper({
  kind,
  bytes,
  analysis,
  busy,
  onBack,
  onConfirm,
}: {
  kind: CsvImportKind;
  bytes: Uint8Array;
  analysis: ImportAnalysis;
  busy: boolean;
  onBack: () => void;
  onConfirm: (mapping: ImportMapping) => void;
}) {
  const [layout, setLayout] = useState<ImportFileLayout>(analysis.layout);
  const [dateFormat, setDateFormat] = useState<CsvDateFormat>(analysis.suggestion.dateFormat);
  const [decimal, setDecimal] = useState<CsvDecimalSeparator>(analysis.suggestion.decimalSeparator);
  const [columns, setColumns] = useState<Record<string, number[]>>(analysis.suggestion.fields);

  // The server's reading is used until the person changes the layout.
  const table = useMemo(
    () =>
      layout === analysis.layout
        ? { decoded: true, header: analysis.header, samples: analysis.samples }
        : tableOf(bytes, layout),
    [analysis, bytes, layout],
  );
  const header = table.header ?? [];

  const fields = useMemo<ColumnMapperField[]>(
    () =>
      IMPORT_FIELDS[kind].map((key) => ({
        key,
        label: fieldText(key),
        required: (REQUIRED_IMPORT_FIELDS[kind] as readonly string[]).includes(key),
        multiple: (MULTIPLE_IMPORT_FIELDS as readonly string[]).includes(key),
      })),
    [kind],
  );
  const mapped = (key: string): boolean => (columns[key]?.length ?? 0) > 0;
  const missing = fields.filter((field) => field.required && !mapped(field.key));
  const nameMissing = kind === 'contacts' && !['organizationName', 'name', 'lastName'].some(mapped);
  const outside = Object.values(columns).some((list) =>
    list.some((column) => column >= header.length),
  );
  const errors: Record<string, string> = {};
  for (const field of missing)
    errors[field.key] = migrationText('fieldMissing', { field: field.label });
  const ready =
    table.decoded &&
    table.header !== null &&
    missing.length === 0 &&
    !nameMissing &&
    !outside &&
    !busy;

  const reason = !table.decoded
    ? migrationText('mapEncodingBroken')
    : table.header === null
      ? migrationText('mapHeaderBroken')
      : missing.length > 0
        ? migrationText('mapMissing', { fields: missing.map((field) => field.label).join(', ') })
        : nameMissing
          ? migrationText('mapNameMissing')
          : null;

  const confirm = () => {
    const fieldsOut: Record<string, number[]> = {};
    for (const [key, list] of Object.entries(columns)) if (list.length > 0) fieldsOut[key] = list;
    onConfirm({ file: layout, dateFormat, decimalSeparator: decimal, fields: fieldsOut });
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <p className="m-0 max-w-content-text text-body">{migrationText('mapIntro')}</p>

      <FormSection title={migrationText('mapFileSection')} columns="2">
        <FormField
          label={migrationText('mapEncoding')}
          {...(table.decoded ? {} : { error: migrationText('mapEncodingBroken') })}
        >
          <Select
            value={layout.encoding}
            options={[
              { value: 'utf-8', label: migrationText('mapEncodingUtf8') },
              { value: 'windows-1252', label: migrationText('mapEncodingWindows') },
            ]}
            onValueChange={(value) => {
              if (value === 'utf-8' || value === 'windows-1252') {
                setLayout({ ...layout, encoding: value satisfies CsvEncoding });
              }
            }}
          />
        </FormField>
        <FormField label={migrationText('mapDelimiter')}>
          <Select
            value={layout.delimiter === '\t' ? 'tab' : layout.delimiter}
            options={[
              { value: ';', label: migrationText('mapDelimiterSemicolon') },
              { value: ',', label: migrationText('mapDelimiterComma') },
              { value: 'tab', label: migrationText('mapDelimiterTab') },
            ]}
            onValueChange={(value) => {
              if (value === ';' || value === ',') setLayout({ ...layout, delimiter: value });
              if (value === 'tab') setLayout({ ...layout, delimiter: '\t' });
            }}
          />
        </FormField>
        <NumberField
          label={migrationText('mapHeaderRow')}
          hint={migrationText('mapHeaderRowHint')}
          value={layout.headerRow}
          min={1}
          max={MAX_CSV_HEADER_ROW}
          onValue={(headerRow) => {
            setLayout({ ...layout, headerRow });
          }}
        />
        <NumberField
          label={migrationText('mapFooterRows')}
          hint={migrationText('mapFooterRowsHint')}
          value={layout.footerRows}
          min={0}
          max={MAX_CSV_FOOTER_ROWS}
          onValue={(footerRows) => {
            setLayout({ ...layout, footerRows });
          }}
        />
      </FormSection>

      <FormSection title={migrationText('mapFormatsSection')} columns="2">
        <FormField label={migrationText('mapDateFormat')}>
          <Select
            value={dateFormat}
            options={CSV_DATE_FORMATS.map((format) => ({
              value: format,
              label: DATE_LABELS[format],
            }))}
            onValueChange={(value) => {
              const found = CSV_DATE_FORMATS.find((format) => format === value);
              if (found) setDateFormat(found);
            }}
          />
        </FormField>
        <FormField label={migrationText('mapDecimal')}>
          <Select
            value={decimal}
            options={[
              { value: ',', label: migrationText('mapDecimalComma') },
              { value: '.', label: migrationText('mapDecimalPoint') },
            ]}
            onValueChange={(value) => {
              if (value === ',' || value === '.') setDecimal(value);
            }}
          />
        </FormField>
      </FormSection>

      <ColumnMapper
        aria-label={migrationText('mapFileSection')}
        columns={header}
        fields={fields}
        value={columns}
        onChange={setColumns}
        samples={table.samples}
        errors={errors}
        disabled={busy}
      />

      {reason === null ? null : <p className="m-0 text-body text-muted">{reason}</p>}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={onBack} disabled={busy}>
          {migrationText('back')}
        </Button>
        <Button variant="primary" onClick={confirm} disabled={!ready} loading={busy}>
          {migrationText('preview')}
        </Button>
      </div>
    </div>
  );
}
