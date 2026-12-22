import {
  SETTINGS_AREAS,
  TEXT_TEMPLATE_KINDS,
  type SettingsArea,
  type SettingsChange,
} from '@billjack/contracts';
import { useState } from 'react';
import { Button, DataTable, FormField, Select, type DataTableColumn } from '../../../ui/index.ts';
import { useChangesQuery } from '../api.ts';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { layoutText } from '../layout.messages.ts';
import { settingsText, type SettingsMessageKey } from '../settings.messages.ts';
import { kindText, templatesText } from '../templates.messages.ts';
import { unitsText } from '../units.messages.ts';

const AREA_TEXT = {
  company: 'areaCompany',
  tax_status: 'areaTaxStatus',
  bank_details: 'areaBankDetails',
  numbering: 'areaNumbering',
  text_template: 'areaTextTemplate',
  layout: 'areaLayout',
  units: 'areaUnits',
} as const satisfies Record<SettingsArea, string>;

const ALL = 'all';

const COMPANY_FIELD = {
  name: 'fieldName',
  nameAddition: 'fieldNameAddition',
  owner: 'fieldOwner',
  legalForm: 'fieldLegalForm',
  street: 'fieldStreet',
  zip: 'fieldZip',
  city: 'fieldCity',
  country: 'fieldCountry',
  phone: 'fieldPhone',
  email: 'fieldEmail',
  website: 'fieldWebsite',
  taxNumber: 'fieldTaxNumber',
  vatId: 'fieldVatId',
  defaultPaymentTermDays: 'fieldPaymentTerm',
  writeoffLimitCents: 'fieldWriteoffLimit',
  coverageGapDays: 'fieldCoverageGapDays',
  staleImportDays: 'fieldStaleImportDays',
  ownPrivateIbans: 'fieldPrivateIbans',
  logo: 'logo',
} as const satisfies Record<string, SettingsMessageKey>;

/** Briefpapier: the labels of the form; the three footer blocks carry the name of their group. */
function layoutFieldLabel(field: string): string | undefined {
  const footer = (label: string): string => `${layoutText('footerTitle')} · ${label}`;
  switch (field) {
    case 'logoPosition':
      return layoutText('logoPosition');
    case 'accentColor':
      return layoutText('accent');
    case 'font':
      return layoutText('font');
    case 'footerCompany':
      return footer(layoutText('footerCompany'));
    case 'footerContact':
      return footer(layoutText('footerContact'));
    case 'footerBank':
      return footer(layoutText('footerBank'));
    case 'returnAddressLine':
      return layoutText('returnLine');
    case 'foldMarks':
      return layoutText('foldMarks');
    case 'paymentCode':
      return layoutText('paymentCode');
    default:
      return undefined;
  }
}

const TEMPLATE_PART = [
  ['.isDefault', () => settingsText('changesTemplateDefault')],
  ['.subject', () => templatesText('fieldSubject')],
  ['.body', () => templatesText('fieldBody')],
  ['.name', () => templatesText('fieldName')],
] as const;

/** Textvorlagen: `<kind>:<name>` with an optional part (`.body`) → "Fußtext Rechnung „Kurz“ · Text". */
function templateFieldLabel(field: string): string | undefined {
  const cut = field.indexOf(':');
  const kind = TEXT_TEMPLATE_KINDS.find((item) => item === field.slice(0, cut));
  if (cut < 0 || kind === undefined) return undefined;
  const rest = field.slice(cut + 1);
  const part = TEMPLATE_PART.find(
    ([suffix]) => rest.endsWith(suffix) && rest.length > suffix.length,
  );
  const name = part ? rest.slice(0, -part[0].length) : rest;
  const title = `${kindText(kind)} „${name}“`;
  return part ? `${title} · ${part[1]()}` : title;
}

const TAX_FIELD = {
  validFrom: 'taxFieldFrom',
  regime: 'taxFieldRegime',
  isFoundingYear: 'taxFieldFounding',
  incomeType: 'taxFieldIncome',
  reason: 'taxFieldReason',
} as const satisfies Record<string, SettingsMessageKey>;

const BANK_FIELD = {
  bankName: 'bankFieldName',
  iban: 'bankFieldIban',
  bic: 'bankFieldBic',
  holder: 'bankFieldHolder',
  showOnDocuments: 'bankFieldShow',
} as const satisfies Record<string, SettingsMessageKey>;

const KIND = {
  invoice: 'kindInvoice',
  correction: 'kindCorrection',
  contact: 'kindContact',
  product: 'kindProduct',
} as const satisfies Record<string, SettingsMessageKey>;

const lookup = (
  table: Readonly<Record<string, SettingsMessageKey>>,
  key: string,
): SettingsMessageKey | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** The German name of a logged field; a key nobody knows is shown as written. */
export function fieldLabel(area: SettingsArea, field: string): string {
  const text = (key: SettingsMessageKey | undefined): string | undefined =>
    key === undefined ? undefined : settingsText(key);
  if (area === 'company') {
    if (field === 'defaultUnitId') return unitsText('defaultLabel');
    return text(lookup(COMPANY_FIELD, field)) ?? field;
  }
  if (area === 'layout') return layoutFieldLabel(field) ?? field;
  if (area === 'units') return field === 'units' ? unitsText('listTitle') : field;
  if (area === 'text_template') return templateFieldLabel(field) ?? field;
  if (area === 'tax_status') return text(lookup(TAX_FIELD, field)) ?? field;
  if (area === 'bank_details') {
    const [bank, key = ''] = field.split(':');
    const label = text(lookup(BANK_FIELD, key));
    return label ? `${bank ?? ''} · ${label}` : field;
  }
  if (area === 'numbering') {
    const [type = '', key = ''] = field.split('.');
    const kind = text(lookup(KIND, type));
    const label =
      key === 'format'
        ? settingsText('numberingFieldFormat')
        : key === 'nextValue'
          ? settingsText('numberingFieldNext')
          : undefined;
    return kind && label ? `${kind} · ${label}` : field;
  }
  return field;
}

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

/** Änderungsprotokoll: every change of the settings, newest first, filtered by area. */
export function ChangesPage() {
  const [area, setArea] = useState<SettingsArea | undefined>(undefined);
  const query = useChangesQuery(area);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  const columns: DataTableColumn<SettingsChange>[] = [
    {
      key: 'when',
      header: settingsText('changesColWhen'),
      cell: (row) => when.format(new Date(row.createdAt)),
      nowrap: true,
    },
    {
      key: 'area',
      header: settingsText('changesColArea'),
      cell: (row) => settingsText(AREA_TEXT[row.area]),
    },
    {
      key: 'field',
      header: settingsText('changesColField'),
      cell: (row) => fieldLabel(row.area, row.field),
      wrap: 'anywhere',
    },
    {
      key: 'old',
      header: settingsText('changesColOld'),
      cell: (row) => row.oldValue ?? settingsText('changesBlank'),
      wrap: 'anywhere',
    },
    {
      key: 'new',
      header: settingsText('changesColNew'),
      cell: (row) => row.newValue ?? settingsText('changesBlank'),
      wrap: 'anywhere',
    },
    { key: 'by', header: settingsText('changesColBy'), cell: (row) => row.changedByName ?? '–' },
  ];

  const state = query.isPending
    ? ({ kind: 'loading', what: settingsText('changesTitle') } as const)
    : query.isError
      ? ({
          kind: 'error',
          title: settingsText('changesLoadFailed'),
          description: settingsText('loadFailedText'),
          onRetry: () => {
            void query.refetch();
          },
        } as const)
      : items.length === 0
        ? ({
            kind: 'empty',
            title: settingsText('changesEmptyTitle'),
            description: settingsText('changesEmptyText'),
          } as const)
        : ({ kind: 'ready' } as const);

  return (
    <SettingsFrame title={settingsText('changesTitle')} lead={settingsText('changesLead')}>
      <FormField label={settingsText('changesFilter')} layout="inline-sm">
        <Select
          value={area ?? ALL}
          onValueChange={(value) => {
            setArea(SETTINGS_AREAS.find((item) => item === value));
          }}
          options={[
            { value: ALL, label: settingsText('changesAllAreas') },
            ...SETTINGS_AREAS.map((item) => ({
              value: item,
              label: settingsText(AREA_TEXT[item]),
            })),
          ]}
        />
      </FormField>
      <DataTable
        label={settingsText('changesTitle')}
        columns={columns}
        data={items}
        getRowId={(row) => row.id}
        state={state}
      />
      {query.hasNextPage ? (
        <div>
          <Button
            variant="secondary"
            loading={query.isFetchingNextPage}
            onClick={() => {
              void query.fetchNextPage();
            }}
          >
            {settingsText('changesMore')}
          </Button>
        </div>
      ) : null}
    </SettingsFrame>
  );
}
