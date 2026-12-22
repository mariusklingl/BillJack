import type { NumberSequence, NumberSequenceType } from '@billjack/contracts';
import { formatNumber, NUMBER_FORMAT_VARIABLES, validateNumberFormat } from '@billjack/domain';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { isApiError, useCan } from '../../../api/index.ts';
import { FormBanner, apiErrorNotice, type ErrorNotice } from '../../../forms/index.ts';
import {
  Banner,
  Button,
  Card,
  DataTable,
  FormField,
  Input,
  Sheet,
  SheetContent,
  SheetSection,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { useNumberSequencesQuery, useSettingsMutation } from '../api.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { settingsText } from '../settings.messages.ts';

const KIND_TEXT = {
  invoice: 'kindInvoice',
  correction: 'kindCorrection',
  contact: 'kindContact',
  product: 'kindProduct',
  offer: 'kindOffer',
} as const satisfies Record<NumberSequenceType, string>;

const VARIABLE_TEXT = {
  '%NUMBER': 'numberingVarNumber',
  '%YYYY': 'numberingVarYYYY',
  '%YY': 'numberingVarYY',
  '%MM': 'numberingVarMM',
  '%M': 'numberingVarM',
  '%DD': 'numberingVarDD',
  '%D': 'numberingVarD',
} as const;

/** Today in the local time zone – only for the preview while typing; the server decides. */
function previewDate(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Nummernkreise (SCR-71): the four ranges, edited in a sheet with a live preview. */
export function NumberSequencesPage() {
  const query = useNumberSequencesQuery();
  const canManage = useCan('manage');
  const [editing, setEditing] = useState<NumberSequence | null>(null);

  const columns: DataTableColumn<NumberSequence>[] = [
    {
      key: 'kind',
      header: settingsText('numberingColKind'),
      cell: (row) => settingsText(KIND_TEXT[row.type]),
    },
    {
      key: 'format',
      header: settingsText('numberingColFormat'),
      cell: (row) => row.format,
    },
    {
      key: 'next',
      header: settingsText('numberingColNext'),
      cell: (row) => String(row.nextValue),
      align: 'end',
      nowrap: true,
    },
    {
      key: 'preview',
      header: settingsText('numberingColPreview'),
      cell: (row) => row.preview,
      nowrap: true,
    },
  ];

  return (
    <SettingsFrame title={settingsText('numberingTitle')} lead={settingsText('numberingLead')}>
      <QueryBoundary query={query}>
        {({ items }) => (
          <Card title={settingsText('numberingTitle')}>
            <Card.Section>
              <DataTable
                label={settingsText('numberingTitle')}
                columns={columns}
                data={items}
                getRowId={(row) => row.type}
                rowActions={
                  canManage
                    ? {
                        visible: 'always',
                        render: (row) => (
                          <Button
                            variant="quiet"
                            size="sm"
                            icon={Pencil}
                            aria-label={`${settingsText('edit')}: ${settingsText(KIND_TEXT[row.type])}`}
                            onClick={() => {
                              setEditing(row);
                            }}
                          >
                            {settingsText('edit')}
                          </Button>
                        ),
                      }
                    : undefined
                }
              />
            </Card.Section>
            <Sheet
              open={editing !== null}
              onOpenChange={(open) => {
                if (!open) setEditing(null);
              }}
            >
              {editing ? (
                <EditSheet
                  key={editing.type}
                  sequence={editing}
                  onDone={() => {
                    setEditing(null);
                  }}
                />
              ) : null}
            </Sheet>
          </Card>
        )}
      </QueryBoundary>
    </SettingsFrame>
  );
}

const FORM_ID = 'number-sequence-form';

function EditSheet({ sequence, onDone }: { sequence: NumberSequence; onDone: () => void }) {
  const [format, setFormatValue] = useState(sequence.format);
  const [nextText, setNextValue] = useState(String(sequence.nextValue));
  const [formatError, setFormatError] = useState<string | undefined>();
  const [nextError, setNextError] = useState<string | undefined>();
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const save = useSettingsMutation(
    (api, body: { type: NumberSequenceType; format: string; nextValue: number }) =>
      api.numberSequences.change(body.type, { format: body.format, nextValue: body.nextValue }),
  );
  // An error at a field disappears as soon as the value changes.
  const setFormat = (value: string) => {
    setFormatValue(value);
    setFormatError(undefined);
  };
  const setNextText = (value: string) => {
    setNextValue(value);
    setNextError(undefined);
  };
  const minimum = sequence.nextValue;
  const nextValue = Number(nextText);
  const nextValid = nextText.trim() !== '' && Number.isSafeInteger(nextValue) && nextValue >= 1;

  const preview = (value: number): string | null =>
    validateNumberFormat(format) === null ? formatNumber(format, value, previewDate()) : null;

  const submit = () => {
    setNotice(null);
    let ok = true;
    if (validateNumberFormat(format) !== null) {
      setFormatError(settingsText('numberingFormatInvalid'));
      ok = false;
    }
    if (!nextValid) {
      setNextError(settingsText('numberingNextInvalid'));
      ok = false;
    } else if (nextValue < minimum) {
      setNextError(settingsText('numberingNotIncreasing', { min: minimum }));
      ok = false;
    }
    if (!ok) return;
    save.mutate(
      { type: sequence.type, format: format.trim(), nextValue },
      {
        onSuccess: () => {
          toast({ tone: 'positive', title: settingsText('numberingSaved') });
          onDone();
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'NUMBER_FORMAT_INVALID') {
            setFormatError(settingsText('numberingFormatInvalid'));
          } else if (isApiError(error) && error.code === 'NUMBER_SEQUENCE_NOT_INCREASING') {
            setNextError(settingsText('numberingNotIncreasing', { min: minimum }));
          } else {
            setNotice(apiErrorNotice(error));
          }
        },
      },
    );
  };

  return (
    <SheetContent
      title={settingsText('numberingEditTitle', { kind: settingsText(KIND_TEXT[sequence.type]) })}
      footer={
        <>
          <Button variant="secondary" onClick={onDone}>
            {settingsText('cancel')}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            shortcut="⌘↵"
            data-sheet-main=""
            loading={save.isPending}
          >
            {settingsText('save')}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        className="m-0 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <FormBanner notice={notice} />
        <FormField
          label={settingsText('numberingFieldFormat')}
          hint={settingsText('numberingFormatHint')}
          error={formatError}
          required
        >
          <Input
            value={format}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setFormat(event.target.value);
            }}
          />
        </FormField>
        <div
          role="group"
          aria-label={settingsText('numberingVariables')}
          className="flex flex-col gap-1"
        >
          {NUMBER_FORMAT_VARIABLES.map((variable) => (
            <div key={variable} className="flex items-center gap-3">
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  setFormat(`${format}${variable}`);
                }}
              >
                {variable}
              </Button>
              <span className="text-meta text-muted">{settingsText(VARIABLE_TEXT[variable])}</span>
            </div>
          ))}
        </div>
        <FormField
          label={settingsText('numberingFieldNext')}
          hint={settingsText('numberingNextHint', { min: minimum })}
          error={nextError}
          required
        >
          <Input
            type="number"
            inputMode="numeric"
            min={minimum}
            value={nextText}
            onChange={(event) => {
              setNextText(event.target.value);
            }}
          />
        </FormField>
        <Banner variant="inline" tone="warning" title={settingsText('numberingWarnTitle')}>
          {settingsText('numberingWarnText')}
        </Banner>
      </form>
      <SheetSection label={settingsText('numberingPreview')}>
        <dl className="text-body m-0 grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-muted">{settingsText('numberingPreviewNext')}</dt>
          <dd className="m-0">{nextValid ? (preview(nextValue) ?? '–') : '–'}</dd>
          <dt className="text-muted">{settingsText('numberingPreviewAfter')}</dt>
          <dd className="m-0">{nextValid ? (preview(nextValue + 1) ?? '–') : '–'}</dd>
        </dl>
      </SheetSection>
    </SheetContent>
  );
}
