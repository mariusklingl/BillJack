// The editor of a template (REC-02, REC-03): customer, schedule, what happens at a date, the
// invoice's texts and items – the sections of the invoice editor, imported, not copied – and the
// mail. Beside it the next six dates with their service periods. Saved with one button: a
// template is no draft, a half-typed one is never stored.
import type {
  IntervalUnit,
  InvoiceContactDefaults,
  PlaceOfSupply,
  RecurringAutomation,
  RecurringTemplate,
  ServicePeriodRule,
} from '@billjack/contracts';
import { MONTH_BASED_RULES } from '@billjack/contracts';
import {
  calculateInvoice,
  firstDateOnOrAfter,
  nextRunFrom,
  upcomingOccurrences,
  type InvoiceCalculation,
} from '@billjack/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker, useNavigate, useParams } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient, useCan, type ApiError } from '../../api/index.ts';
import {
  Banner,
  Button,
  Card,
  DateInput,
  Dialog,
  DialogContent,
  DialogFooter,
  EditorPage,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  Radio,
  RadioGroup,
  Select,
  Skeleton,
  Switch,
  toast,
} from '../../ui/index.ts';
import { ContactSheet } from '../contacts/public.ts';
import {
  FooterSection,
  ItemsSection,
  PlaceholderField,
  RecipientSection,
  TextsSection,
  editorContextOptions,
  fetchContactDefaults,
  invoiceContentOf,
  type InvoiceFormState,
} from '../invoices/public.ts';
import { useUnitsQuery } from '../settings/public.ts';
import { templateOptions, useCreateTemplate, useUpdateTemplate } from './api.ts';
import {
  formOfTemplate,
  inputOf,
  newForm,
  scheduleOf,
  type RecurringForm,
} from './editor-state.ts';
import { recurringText } from './recurring.messages.ts';
import { UpcomingDates } from './UpcomingDates.tsx';
import { AUTOMATION_LABEL, AUTOMATION_TEXT, RULE_HINT, RULE_LABEL, todayIso } from './words.ts';

const UNITS: readonly { value: IntervalUnit; label: string }[] = [
  { value: 'day', label: recurringText('optionDay') },
  { value: 'week', label: recurringText('optionWeek') },
  { value: 'month', label: recurringText('optionMonth') },
  { value: 'year', label: recurringText('optionYear') },
];
const RULES: readonly ServicePeriodRule[] = [
  'calendar_month',
  'previous_month',
  'run_to_next',
  'none',
];
const AUTOMATIONS: readonly RecurringAutomation[] = [
  'remind',
  'draft',
  'finalize',
  'finalize_and_send',
];
const PREVIEW_COUNT = 6;

/** `/recurring/new` and `/recurring/$templateId/edit`. */
export function RecurringEditorPage() {
  const params: Record<string, unknown> = useParams({ strict: false });
  const templateId = typeof params['templateId'] === 'string' ? params['templateId'] : '';
  const client = useApiClient();
  const template = useQuery({ ...templateOptions(client, templateId), enabled: templateId !== '' });
  const context = useQuery(editorContextOptions(client));

  if ((templateId !== '' && template.isPending) || context.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
      </div>
    );
  }
  if (template.isError || context.isError) {
    const error = template.error ?? context.error;
    const missing = isApiError(error) && error.status === 404;
    return (
      <EmptyState
        kind="error"
        title={missing ? recurringText('notFoundTitle') : recurringText('loadFailedTitle')}
        description={missing ? recurringText('notFoundText') : recurringText('errorText')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/recurring">{recurringText('backToList')}</Link>
          </Button>
        }
      />
    );
  }
  return (
    <EditorForm
      key={template.data ? `${template.data.id}:${String(template.data.revision)}` : 'new'}
      template={template.data ?? null}
      smallBusinessNotice={context.data.issuer.smallBusinessNotice || null}
      taxMode={context.data.taxMode}
    />
  );
}

type FormProps = {
  template: RecurringTemplate | null;
  smallBusinessNotice: string | null;
  taxMode: 'small_business' | 'standard' | null;
};

function EditorForm({ template, smallBusinessNotice, taxMode }: FormProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const disabled = !canWrite;
  const today = todayIso();
  const initial = useMemo(
    () => (template ? formOfTemplate(template) : newForm(today)),
    [template, today],
  );
  const [form, setForm] = useState<RecurringForm>(initial);
  const [serverErrors, setServerErrors] = useState<Readonly<Record<string, string>>>({});
  const [problem, setProblem] = useState<'failed' | 'stale' | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [creatingContact, setCreatingContact] = useState<string | null>(null);
  const [suggestedPlace, setSuggestedPlace] = useState<PlaceOfSupply | null>(null);
  const allowLeave = useRef(false);
  const create = useCreateTemplate();
  const update = useUpdateTemplate(template?.id ?? '');
  const saving = create.isPending || update.isPending;
  const units = useUnitsQuery();

  const patch = (change: Partial<RecurringForm>) => {
    setForm((current) => ({ ...current, ...change }));
  };
  const patchInvoice = (change: Partial<InvoiceFormState>) => {
    setForm((current) => ({ ...current, invoice: { ...current.invoice, ...change } }));
  };

  const { input, errors } = useMemo(() => inputOf(form), [form]);
  const shownErrors = useMemo<Readonly<Record<string, string>>>(
    () => (submitted ? { ...errors, ...serverErrors } : serverErrors),
    [submitted, errors, serverErrors],
  );
  const itemErrors = useMemo(() => {
    const result: Record<string, string> = {};
    for (const [path, message] of Object.entries(shownErrors)) {
      if (path.startsWith('content.')) result[path.slice('content.'.length)] = message;
    }
    return result;
  }, [shownErrors]);

  const contactId = form.invoice.contactId;
  const defaults = useQuery({
    queryKey: ['recurring', 'contact-defaults', contactId],
    queryFn: () => fetchContactDefaults(client, contactId ?? ''),
    enabled: contactId !== null,
    staleTime: 60_000,
  });

  // Unreadable parts count as empty for the running total, as in the invoice editor.
  const content = useMemo(() => invoiceContentOf(form.invoice).content, [form.invoice]);
  const calculation = useMemo<InvoiceCalculation>(
    () =>
      calculateInvoice(
        content.items,
        content.totalDiscount,
        taxMode === 'standard' ? null : (taxMode ?? 'small_business'),
      ),
    [content.items, content.totalDiscount, taxMode],
  );

  const schedule = scheduleOf(form);
  // R-ABO-05: a saved template continues behind its last run and its last billed period – the
  // preview shows the dates as saving will set them, never a period billed already.
  const lastPeriodStart = template?.lastPeriodStart ?? null;
  const billedUntil = template?.billedUntil ?? null;
  const preview = useMemo(() => {
    if (!schedule) return [];
    const from = schedule.startDate > today ? schedule.startDate : today;
    const first =
      lastPeriodStart === null && billedUntil === null
        ? firstDateOnOrAfter(schedule, from)
        : nextRunFrom(schedule, today, lastPeriodStart, billedUntil);
    return first === null ? [] : upcomingOccurrences(schedule, first, PREVIEW_COUNT);
  }, [schedule, today, lastPeriodStart, billedUntil]);

  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !allowLeave.current && canWrite,
    enableBeforeUnload: () => dirty && canWrite,
    withResolver: true,
  });

  const applyDefaults = (id: string, data: InvoiceContactDefaults) => {
    patchInvoice({
      contactId: id,
      recipient: data.recipient,
      placeOfSupply: data.placeOfSupply,
      paymentTerm: String(data.paymentTermDays),
    });
    setSuggestedPlace(data.placeOfSupply);
    queryClient.setQueryData(['recurring', 'contact-defaults', id], data);
  };
  const pickContact = (id: string) => {
    if (id === contactId) return;
    void queryClient
      .fetchQuery({
        queryKey: ['recurring', 'contact-defaults', id],
        queryFn: () => fetchContactDefaults(client, id),
        staleTime: 0,
      })
      .then((data) => {
        applyDefaults(id, data);
      })
      .catch(() => {
        toast({ tone: 'critical', title: recurringText('actionFailed') });
      });
  };

  const save = async () => {
    setSubmitted(true);
    setProblem(null);
    setServerErrors({});
    if (!input) {
      setProblem('failed');
      return;
    }
    try {
      const saved = template
        ? await update.mutateAsync({ ...input, revision: template.revision })
        : await create.mutateAsync(input);
      toast({ tone: 'positive', title: recurringText('saved') });
      allowLeave.current = true;
      await navigate({ to: '/recurring/$templateId', params: { templateId: saved.id } });
    } catch (error) {
      const apiError = isApiError(error) ? error : null;
      if (apiError?.code === 'RECURRING_TEMPLATE_STALE') {
        setProblem('stale');
        return;
      }
      setServerErrors(issuesOf(apiError));
      setProblem('failed');
    }
  };

  const title = template ? recurringText('editTitle') : recurringText('newTitle');
  const errorOf = (path: string) => shownErrors[path];

  return (
    <>
      <EditorPage
        narrowNotice={
          <EmptyState
            kind="error"
            title={recurringText('narrowTitle')}
            description={recurringText('narrowText')}
            actions={
              <Button variant="secondary" asChild>
                <Link to="/recurring">{recurringText('backToList')}</Link>
              </Button>
            }
          />
        }
        header={
          <div className="flex flex-col gap-4">
            {problem === 'stale' ? (
              <Banner
                variant="box"
                tone="critical"
                title={recurringText('saveStale')}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      allowLeave.current = true;
                      void queryClient.invalidateQueries({ queryKey: ['recurring', 'detail'] });
                    }}
                  >
                    {recurringText('reload')}
                  </Button>
                }
              />
            ) : null}
            {problem === 'failed' ? (
              <Banner variant="box" tone="critical" title={recurringText('saveFailed')} />
            ) : null}
            <PageHeader
              context={
                <PageHeaderCrumbs
                  items={[
                    {
                      label: recurringText('listTitle'),
                      asChild: true as const,
                      children: <Link to="/recurring" />,
                    },
                    { label: template ? recurringText('crumbEdit') : recurringText('crumbNew') },
                  ]}
                />
              }
              title={title}
              aside={
                <PageHeaderAside
                  actions={
                    <>
                      <Button variant="secondary" asChild>
                        {template ? (
                          <Link to="/recurring/$templateId" params={{ templateId: template.id }}>
                            {recurringText('cancel')}
                          </Link>
                        ) : (
                          <Link to="/recurring">{recurringText('cancel')}</Link>
                        )}
                      </Button>
                      {disabled ? null : (
                        <Button
                          variant="primary"
                          loading={saving}
                          onClick={() => {
                            void save();
                          }}
                        >
                          {recurringText('save')}
                        </Button>
                      )}
                    </>
                  }
                />
              }
            />
          </div>
        }
        form={
          <div className="flex flex-col gap-10">
            <div data-field="contactId" className="flex flex-col gap-2">
              <RecipientSection
                contactId={contactId}
                recipient={form.invoice.recipient}
                placeOfSupply={form.invoice.placeOfSupply}
                suggestedPlace={suggestedPlace ?? defaults.data?.placeOfSupply ?? null}
                disabled={disabled}
                onPickContact={pickContact}
                onCreateContact={(text) => {
                  setCreatingContact(text);
                }}
                onRecipientChange={(recipient) => {
                  patchInvoice({ recipient });
                }}
                onPlaceChange={(placeOfSupply) => {
                  patchInvoice({ placeOfSupply });
                }}
              />
              {errorOf('contactId') ? (
                <Banner variant="inline" tone="critical" title={errorOf('contactId') ?? ''} />
              ) : null}
            </div>

            <ScheduleSection
              form={form}
              disabled={disabled}
              errorOf={errorOf}
              onChange={patch}
              isNew={template === null}
            />

            <section aria-labelledby="recurring-automation" className="flex flex-col gap-4">
              <h2 id="recurring-automation" className="text-section m-0">
                {recurringText('sectionAutomation')}
              </h2>
              <RadioGroup
                variant="card"
                aria-labelledby="recurring-automation"
                value={form.automation}
                disabled={disabled}
                onValueChange={(value) => {
                  const automation = AUTOMATIONS.find((option) => option === value);
                  if (automation) patch({ automation });
                }}
              >
                {AUTOMATIONS.map((automation) => (
                  <Radio
                    key={automation}
                    value={automation}
                    label={recurringText(AUTOMATION_LABEL[automation])}
                    description={recurringText(AUTOMATION_TEXT[automation])}
                  />
                ))}
              </RadioGroup>
              {form.automation === 'finalize_and_send' ? (
                <Banner
                  variant="inline"
                  tone={defaults.data && defaults.data.email === null ? 'warning' : 'info'}
                  title={
                    defaults.data && defaults.data.email === null
                      ? recurringText('sendNeedsBillingEmail')
                      : template?.autoSendReady && template.contactId === contactId
                        ? recurringText('sendReady')
                        : recurringText('sendNeedsMailbox')
                  }
                />
              ) : null}
            </section>

            <TextsSection form={form.invoice} disabled={disabled} onChange={patchInvoice} />
            <ItemsSection
              items={form.invoice.items}
              totalDiscount={form.invoice.totalDiscount}
              calculation={calculation}
              errors={itemErrors}
              units={units.data?.items.map((unit) => unit.label)}
              smallBusinessNotice={smallBusinessNotice}
              disabled={disabled}
              onItemsChange={(items) => {
                patchInvoice({ items });
              }}
              onTotalDiscountChange={(totalDiscount) => {
                patchInvoice({ totalDiscount });
              }}
            />
            <FooterSection form={form.invoice} disabled={disabled} onChange={patchInvoice} />

            <section aria-labelledby="recurring-payment" className="flex flex-col gap-4">
              <h2 id="recurring-payment" className="text-section m-0">
                {recurringText('sectionPayment')}
              </h2>
              <FormField
                label={recurringText('fieldPaymentTerm')}
                data-field="content.paymentTermDays"
                {...(errorOf('content.paymentTermDays')
                  ? { error: errorOf('content.paymentTermDays') }
                  : {})}
              >
                <Input
                  inputMode="numeric"
                  className="w-field-min"
                  value={form.invoice.paymentTerm}
                  disabled={disabled}
                  onChange={(event) => {
                    patchInvoice({ paymentTerm: event.target.value });
                  }}
                />
              </FormField>
            </section>

            {form.automation === 'finalize_and_send' ? (
              <section aria-labelledby="recurring-mail" className="flex flex-col gap-4">
                <h2 id="recurring-mail" className="text-section m-0">
                  {recurringText('sectionMail')}
                </h2>
                <p className="text-meta text-muted m-0">{recurringText('mailRecipientNote')}</p>
                <Switch
                  label={recurringText('mailOwn')}
                  description={recurringText('mailOwnHint')}
                  checked={form.ownMail}
                  disabled={disabled}
                  onCheckedChange={(ownMail) => {
                    patch({ ownMail });
                  }}
                />
                {form.ownMail ? (
                  <>
                    <PlaceholderField
                      path="mail.subject"
                      label={recurringText('fieldMailSubject')}
                      value={form.mailSubject}
                      multiline={false}
                      placeholders
                      required
                      disabled={disabled}
                      error={errorOf('mail.subject')}
                      onChange={(mailSubject) => {
                        patch({ mailSubject });
                      }}
                    />
                    <PlaceholderField
                      path="mail.body"
                      label={recurringText('fieldMailBody')}
                      value={form.mailBody}
                      multiline
                      placeholders
                      required
                      disabled={disabled}
                      error={errorOf('mail.body')}
                      onChange={(mailBody) => {
                        patch({ mailBody });
                      }}
                    />
                  </>
                ) : null}
              </section>
            ) : null}
          </div>
        }
        preview={
          <Card title={recurringText('previewTitle')}>
            <Card.Section>
              <UpcomingDates
                dates={preview.map((occurrence) => ({
                  date: occurrence.date,
                  start: occurrence.servicePeriod?.start ?? null,
                  end: occurrence.servicePeriod?.end ?? null,
                }))}
              />
            </Card.Section>
          </Card>
        }
      />

      <Dialog
        variant="form"
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
      >
        <DialogContent
          title={recurringText('leaveTitle')}
          description={recurringText('leaveText')}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={recurringText('leaveStay')}
              confirm={{
                label: recurringText('leaveGo'),
                onClick: () => {
                  blocker.proceed?.();
                },
              }}
            />
          }
        />
      </Dialog>

      {creatingContact !== null ? (
        <ContactSheet
          initialName={creatingContact}
          onClose={() => {
            setCreatingContact(null);
          }}
          onSaved={(contact) => {
            setCreatingContact(null);
            pickContact(contact.id);
          }}
        />
      ) : null}
    </>
  );
}

/** Field problems of a 400, by path; everything else as one problem without a field. */
function issuesOf(error: ApiError | null): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error?.issues ?? []) result[issue.path] = issue.message;
  return result;
}

type ScheduleProps = {
  form: RecurringForm;
  disabled: boolean;
  isNew: boolean;
  errorOf: (path: string) => string | undefined;
  onChange: (patch: Partial<RecurringForm>) => void;
};

function ScheduleSection({ form, disabled, isNew, errorOf, onChange }: ScheduleProps) {
  const monthBased = form.intervalUnit === 'month' || form.intervalUnit === 'year';
  const ruleOptions = RULES.map((rule) => ({
    value: rule,
    label: recurringText(RULE_LABEL[rule]),
    disabled: MONTH_BASED_RULES.includes(rule) && !monthBased,
  }));
  const fieldError = (path: string) => {
    const message = errorOf(path);
    return message ? { error: message } : {};
  };
  return (
    <section aria-labelledby="recurring-schedule" className="flex flex-col gap-4">
      <h2 id="recurring-schedule" className="text-section m-0">
        {recurringText('sectionSchedule')}
      </h2>
      <div className="grid grid-cols-1 gap-4 narrow:grid-cols-2">
        <FormField
          label={recurringText('fieldIntervalCount')}
          data-field="schedule.intervalCount"
          {...fieldError('schedule.intervalCount')}
        >
          <Input
            inputMode="numeric"
            className="w-field-min"
            value={form.intervalCount}
            disabled={disabled}
            onChange={(event) => {
              onChange({ intervalCount: event.target.value });
            }}
          />
        </FormField>
        <FormField label={recurringText('fieldIntervalUnit')}>
          <Select
            options={UNITS}
            value={form.intervalUnit}
            disabled={disabled}
            onValueChange={(value) => {
              const unit = UNITS.find((option) => option.value === value)?.value;
              if (!unit) return;
              const keepsRule = unit === 'month' || unit === 'year';
              onChange({
                intervalUnit: unit,
                ...(keepsRule || !MONTH_BASED_RULES.includes(form.servicePeriodRule)
                  ? {}
                  : { servicePeriodRule: 'run_to_next' }),
              });
            }}
          />
        </FormField>
        <FormField
          label={recurringText('fieldStartDate')}
          required
          data-field="schedule.startDate"
          {...fieldError('schedule.startDate')}
        >
          <DateInput
            value={form.startDate}
            disabled={disabled}
            onValueChange={(startDate) => {
              onChange({ startDate });
            }}
          />
        </FormField>
        <FormField
          label={recurringText('fieldEndDate')}
          hint={recurringText('fieldEndDateHint')}
          data-field="schedule.endDate"
          {...fieldError('schedule.endDate')}
        >
          <DateInput
            value={form.endDate}
            disabled={disabled}
            onValueChange={(endDate) => {
              onChange({ endDate });
            }}
          />
        </FormField>
      </div>
      <FormField
        label={recurringText('fieldServicePeriod')}
        hint={recurringText(RULE_HINT[form.servicePeriodRule])}
        data-field="schedule.servicePeriodRule"
        {...fieldError('schedule.servicePeriodRule')}
      >
        <Select
          options={ruleOptions}
          value={form.servicePeriodRule}
          disabled={disabled}
          onValueChange={(value) => {
            const rule = RULES.find((option) => option === value);
            if (rule) onChange({ servicePeriodRule: rule });
          }}
        />
      </FormField>
      {isNew ? null : <p className="text-meta text-muted m-0">{recurringText('noBackBilling')}</p>}
    </section>
  );
}
