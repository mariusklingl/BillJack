import type { TaxStatusPeriod } from '@billjack/contracts';
import { INCOME_TYPES } from '@billjack/contracts';
import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import { Controller } from 'react-hook-form';
import { isApiError, useCan } from '../../../api/index.ts';
import { applyApiError, FormBanner, useApiForm, type ErrorNotice } from '../../../forms/index.ts';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  DateInput,
  Dialog,
  DialogContent,
  DialogFooter,
  EmptyState,
  FormField,
  Input,
  KeyValueList,
  Radio,
  RadioGroup,
  formatDate,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { useSettingsMutation, useTaxStatusQuery, useTextTemplatesQuery } from '../api.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { settingsText } from '../settings.messages.ts';
import { TAX_FIELDS, TAX_FORM_DEFAULTS, taxFormSchema } from '../tax-status-form.ts';

const INCOME_TEXT = { trade: 'incomeTrade', freelance: 'incomeFreelance' } as const;
const REGIME_TEXT = { small_business: 'regimeSmall', standard: 'regimeStandard' } as const;
const FORM_ID = 'tax-status-form';

/** Steuerstatus (SCR-79): the status today, the history, and a dated change. */
export function TaxStatusPage() {
  const query = useTaxStatusQuery();
  // R-KU-02: the notice as the workspace worded it (Textvorlagen); the default until it is loaded.
  const templates = useTextTemplatesQuery();
  const notice =
    templates.data?.items.find((item) => item.kind === 'small_business_notice' && item.isDefault)
      ?.body ?? settingsText('taxNoticeSmall');
  const canManage = useCan('manage');
  const [open, setOpen] = useState(false);
  return (
    <SettingsFrame title={settingsText('taxPageTitle')} lead={settingsText('taxPageLead')}>
      <QueryBoundary query={query}>
        {({ current, periods }) => (
          <>
            <Card
              title={settingsText('taxCurrent')}
              meta={
                canManage && current ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={CalendarClock}
                    onClick={() => {
                      setOpen(true);
                    }}
                  >
                    {settingsText('taxChange')}
                  </Button>
                ) : undefined
              }
            >
              <Card.Section>
                {current ? (
                  <KeyValueList
                    aria-label={settingsText('taxCurrent')}
                    items={[
                      {
                        label: settingsText('taxKeyStatus'),
                        value: settingsText(REGIME_TEXT[current.regime]),
                      },
                      {
                        label: settingsText('taxKeySince'),
                        value: formatDate(current.validFrom),
                      },
                      {
                        label: settingsText('taxKeyIncome'),
                        value: settingsText(INCOME_TEXT[current.incomeType]),
                      },
                      {
                        label: settingsText('taxKeyFounding'),
                        value: settingsText(current.isFoundingYear ? 'yes' : 'no'),
                      },
                      {
                        label: settingsText('taxKeyNotice'),
                        value: current.regime === 'small_business' ? notice : null,
                      },
                    ]}
                  />
                ) : (
                  <EmptyState
                    size="inline"
                    kind="first-run"
                    title={settingsText('taxNoneTitle')}
                    description={settingsText('taxNoneText')}
                    actions={
                      canManage ? (
                        <Button
                          variant="primary"
                          onClick={() => {
                            setOpen(true);
                          }}
                        >
                          {settingsText('taxFirst')}
                        </Button>
                      ) : undefined
                    }
                  />
                )}
              </Card.Section>
            </Card>
            <History periods={periods} />
            {open ? (
              <ChangeDialog
                onClose={() => {
                  setOpen(false);
                }}
              />
            ) : null}
          </>
        )}
      </QueryBoundary>
    </SettingsFrame>
  );
}

function History({ periods }: { periods: readonly TaxStatusPeriod[] }) {
  const columns: DataTableColumn<TaxStatusPeriod>[] = [
    {
      key: 'from',
      header: settingsText('taxColFrom'),
      cell: (row) => formatDate(row.validFrom),
      nowrap: true,
    },
    {
      key: 'to',
      header: settingsText('taxColTo'),
      cell: (row) =>
        row.superseded ? (
          <Badge tone="neutral" title={settingsText('taxSupersededHint')}>
            {settingsText('taxSuperseded')}
          </Badge>
        ) : row.validTo ? (
          formatDate(row.validTo)
        ) : (
          settingsText('taxOpen')
        ),
      nowrap: true,
    },
    {
      key: 'status',
      header: settingsText('taxColStatus'),
      cell: (row) => settingsText(REGIME_TEXT[row.regime]),
    },
    {
      key: 'income',
      header: settingsText('taxColIncome'),
      cell: (row) => settingsText(INCOME_TEXT[row.incomeType]),
    },
    { key: 'reason', header: settingsText('taxColReason'), cell: (row) => row.reason },
    {
      key: 'recorded',
      header: settingsText('taxColRecorded'),
      cell: (row) =>
        `${formatDate(row.createdAt.slice(0, 10))}${row.createdByName ? ` · ${row.createdByName}` : ''}`,
    },
  ];
  return (
    <Card title={settingsText('taxHistory')}>
      <Card.Section>
        <p className="m-0 text-muted">{settingsText('taxHistoryLead')}</p>
        <DataTable
          label={settingsText('taxHistory')}
          columns={columns}
          data={periods}
          getRowId={(row) => row.id}
          state={
            periods.length === 0
              ? { kind: 'empty', title: settingsText('taxNoneTitle') }
              : { kind: 'ready' }
          }
        />
      </Card.Section>
    </Card>
  );
}

function ChangeDialog({ onClose }: { onClose: () => void }) {
  const form = useApiForm(taxFormSchema, TAX_FORM_DEFAULTS);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const create = useSettingsMutation((api, body: Parameters<typeof api.taxStatus.create>[0]) =>
    api.taxStatus.create(body),
  );
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    if (values.incomeType === '') {
      form.setError('incomeType', { type: 'required', message: settingsText('taxIncomeRequired') });
      return;
    }
    try {
      await create.mutateAsync({ ...values, incomeType: values.incomeType });
      toast({ tone: 'positive', title: settingsText('taxSaved') });
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'TAX_REGIME_NOT_AVAILABLE') {
        setNotice({
          title: settingsText('taxRegimeUnavailableTitle'),
          text: settingsText('taxRegimeUnavailableText'),
        });
        return;
      }
      setNotice(applyApiError(form, error, TAX_FIELDS));
    }
  });

  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        title={settingsText('taxDialogTitle')}
        description={settingsText('taxDialogDescription')}
        busy={create.isPending}
        footer={
          <DialogFooter
            cancelLabel={settingsText('cancel')}
            confirm={{
              label: settingsText('taxSubmit'),
              type: 'submit',
              form: FORM_ID,
              loading: create.isPending,
            }}
          />
        }
      >
        <form
          id={FORM_ID}
          noValidate
          className="m-0 flex flex-col gap-4"
          onSubmit={(event) => {
            void onSubmit(event);
          }}
        >
          <FormBanner notice={notice} />
          <FormField
            label={settingsText('taxFieldFrom')}
            hint={settingsText('taxFieldFromHint')}
            error={errors.validFrom?.message}
            required
          >
            <Controller
              control={form.control}
              name="validFrom"
              render={({ field }) => (
                <DateInput
                  value={field.value === '' ? null : field.value}
                  onValueChange={(value) => {
                    field.onChange(value ?? '');
                  }}
                  onBlur={field.onBlur}
                />
              )}
            />
          </FormField>
          <FormField label={settingsText('taxFieldRegime')} error={errors.regime?.message}>
            <Controller
              control={form.control}
              name="regime"
              render={({ field }) => (
                <RadioGroup
                  aria-label={settingsText('taxFieldRegime')}
                  value={field.value}
                  onValueChange={field.onChange}
                >
                  <Radio
                    value="small_business"
                    label={settingsText('regimeSmall')}
                    description={settingsText('taxRegimeSmallDescription')}
                  />
                  <Radio
                    value="standard"
                    label={settingsText('regimeStandard')}
                    description={settingsText('taxRegimeStandardDescription')}
                    disabled
                  />
                </RadioGroup>
              )}
            />
          </FormField>
          <Controller
            control={form.control}
            name="isFoundingYear"
            render={({ field }) => (
              <Checkbox
                label={settingsText('taxFieldFounding')}
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
          <FormField
            label={settingsText('taxFieldIncome')}
            hint={settingsText('taxFieldIncomeHint')}
            error={errors.incomeType?.message}
            required
          >
            <Controller
              control={form.control}
              name="incomeType"
              render={({ field }) => (
                <RadioGroup
                  aria-label={settingsText('taxFieldIncome')}
                  value={field.value}
                  onValueChange={field.onChange}
                >
                  {INCOME_TYPES.map((type) => (
                    <Radio
                      key={type}
                      value={type}
                      label={settingsText(INCOME_TEXT[type])}
                      description={settingsText(
                        type === 'trade'
                          ? 'taxIncomeTradeDescription'
                          : 'taxIncomeFreelanceDescription',
                      )}
                    />
                  ))}
                </RadioGroup>
              )}
            />
          </FormField>
          <FormField
            label={settingsText('taxFieldReason')}
            hint={settingsText('taxFieldReasonHint')}
            error={errors.reason?.message}
            required
          >
            <Input multiline="auto" {...form.register('reason')} />
          </FormField>
        </form>
      </DialogContent>
    </Dialog>
  );
}
