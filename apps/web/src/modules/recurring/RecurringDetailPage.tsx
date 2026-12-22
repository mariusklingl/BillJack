// One template (REC-04, REC-06, REC-07): status with pause, resume and end; the facts in clear
// words; the next six dates; the history of its runs with a link to every invoice, and what a
// run still wants from a person – create, try again, skip, mark as seen.
import type { RecurringRun, RecurringTemplate } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { MoreHorizontal, Pause, Pencil, Play, Plus, Square } from 'lucide-react';
import { useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  AutomationMark,
  Banner,
  Button,
  Card,
  DataTable,
  DataTableLead,
  DataTableSub,
  DetailPage,
  Dialog,
  DialogContent,
  DialogFooter,
  EmptyState,
  IconButton,
  KeyValueList,
  Menu,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  Skeleton,
  StatusBadge,
  formatDate,
  toast,
  type DataTableColumn,
  type KeyValueItem,
} from '../../ui/index.ts';
import {
  runsOptions,
  templateOptions,
  useGenerateNow,
  useRunAction,
  useTemplateAction,
  type RunAction,
  type TemplateAction,
} from './api.ts';
import { contactNameOptions } from './contacts.ts';
import { recurringText } from './recurring.messages.ts';
import { UpcomingDates } from './UpcomingDates.tsx';
import {
  AUTOMATION_LABEL,
  AUTOMATION_MODE,
  RULE_LABEL,
  STATUS_BADGE,
  runMarks,
  runNeedsAttention,
  runResultText,
  scheduleText,
  todayIso,
} from './words.ts';

export function RecurringDetailPage() {
  const params: Record<string, unknown> = useParams({ strict: false });
  const id = typeof params['templateId'] === 'string' ? params['templateId'] : '';
  const client = useApiClient();
  const query = useQuery(templateOptions(client, id));

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
      </div>
    );
  }
  if (query.isError) {
    const missing = isApiError(query.error) && query.error.status === 404;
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
  return <TemplateDetail template={query.data} />;
}

const ACTION_TOAST = { pause: 'paused', resume: 'resumed', end: 'ended' } as const;
const RUN_TOAST = {
  generate: 'runCreated',
  skip: 'runSkippedToast',
  acknowledge: 'runAcknowledged',
} as const;

function TemplateDetail({ template }: { template: RecurringTemplate }) {
  const client = useApiClient();
  const navigate = useNavigate();
  const canWrite = useCan('write');
  const runs = useQuery(runsOptions(client, template.id));
  const customer = useQuery(contactNameOptions(client, template.contactId));
  const action = useTemplateAction(template.id);
  const generate = useGenerateNow(template.id);
  const runAction = useRunAction();
  const [ending, setEnding] = useState(false);
  const today = todayIso();

  const run = (next: TemplateAction) => {
    action.mutate(next, {
      onSuccess: () => {
        setEnding(false);
        toast({ tone: 'positive', title: recurringText(ACTION_TOAST[next]) });
      },
      onError: () => {
        toast({ tone: 'critical', title: recurringText('actionFailed') });
      },
    });
  };
  const generateNow = () => {
    generate.mutate(undefined, {
      onSuccess: (created) => {
        toast({ tone: 'positive', title: recurringText('generated') });
        if (created.invoiceId) {
          void navigate({
            to: '/invoices/$invoiceId/edit',
            params: { invoiceId: created.invoiceId },
          });
        }
      },
      onError: () => {
        toast({ tone: 'critical', title: recurringText('generateFailed') });
      },
    });
  };
  const onRun = (runId: string, next: RunAction) => {
    runAction.mutate(
      { runId, action: next },
      {
        onSuccess: () => {
          toast({ tone: 'positive', title: recurringText(RUN_TOAST[next]) });
        },
        onError: () => {
          toast({ tone: 'critical', title: recurringText('actionFailed') });
        },
      },
    );
  };

  const badge = STATUS_BADGE[template.status];
  const { schedule } = template;
  const active = template.status === 'active';
  const facts: KeyValueItem[] = [
    {
      label: recurringText('factCustomer'),
      value: customer.data ?? template.content.recipient?.name ?? '…',
    },
    { label: recurringText('factSchedule'), value: scheduleText(schedule) },
    {
      label: recurringText('factNext'),
      value: active && template.nextRunDate ? formatDate(template.nextRunDate) : '–',
    },
    {
      label: recurringText('factLast'),
      value: template.lastPeriodStart ? formatDate(template.lastPeriodStart) : '–',
    },
    {
      label: recurringText('factServicePeriod'),
      value: recurringText(RULE_LABEL[schedule.servicePeriodRule]),
    },
    {
      label: recurringText('factAutomation'),
      value: <AutomationMark mode={AUTOMATION_MODE[template.automation]} />,
      sub: recurringText(AUTOMATION_LABEL[template.automation]),
    },
    {
      label: recurringText('factAmount'),
      value: <Amount value={template.grossCents} weight="semibold" />,
    },
    { label: recurringText('factMonthly'), value: <Amount value={template.monthlyCents} /> },
    {
      label: recurringText('factEnd'),
      value: schedule.endDate ? formatDate(schedule.endDate) : recurringText('factEndOpen'),
    },
  ];

  const banner =
    template.status === 'paused' ? (
      <Banner variant="box" tone="info" title={recurringText('pausedBanner')} />
    ) : template.status === 'ended' ? (
      <Banner variant="box" tone="locked" title={recurringText('endedBanner')} />
    ) : template.nextRunDate !== null && template.nextRunDate < today ? (
      <Banner variant="box" tone="warning" title={recurringText('backlogBanner')} />
    ) : template.nextRunDate === null && schedule.endDate !== null ? (
      <Banner
        variant="box"
        tone="info"
        title={recurringText('waitsForEnd', { date: formatDate(schedule.endDate) })}
      />
    ) : template.automation === 'finalize_and_send' && !template.autoSendReady ? (
      <Banner
        variant="box"
        tone="warning"
        title={
          template.billingEmailMissing
            ? recurringText('sendNeedsBillingEmail')
            : recurringText('sendNeedsMailbox')
        }
      />
    ) : undefined;

  const columns: readonly DataTableColumn<RecurringRun>[] = [
    {
      key: 'date',
      header: recurringText('colDate'),
      cell: (row) => <DataTableLead primary>{formatDate(row.periodStart)}</DataTableLead>,
      nowrap: true,
      stack: 'lead',
    },
    {
      key: 'period',
      header: recurringText('colPeriod'),
      cell: (row) =>
        row.servicePeriodStart && row.servicePeriodEnd
          ? `${formatDate(row.servicePeriodStart)} – ${formatDate(row.servicePeriodEnd)}`
          : '–',
      nowrap: true,
      stack: 'meta',
    },
    {
      key: 'result',
      header: recurringText('colResult'),
      cell: (row) => (
        <>
          <span>{runResultText(row)}</span>
          {runMarks(row).length > 0 ? (
            <DataTableSub>{runMarks(row).join(' · ')}</DataTableSub>
          ) : null}
        </>
      ),
      wrap: 'anywhere',
      stack: 'foot',
    },
    {
      key: 'invoice',
      header: recurringText('colInvoice'),
      cell: (row) =>
        row.invoiceId ? (
          <Link
            to={row.invoiceNumber ? '/invoices/$invoiceId' : '/invoices/$invoiceId/edit'}
            params={{ invoiceId: row.invoiceId }}
            className="text-link"
          >
            {row.invoiceNumber ?? recurringText('draftNumber')}
          </Link>
        ) : (
          '–'
        ),
      nowrap: true,
      stack: 'meta',
    },
    {
      key: 'actions',
      header: recurringText('colActions'),
      cell: (row) =>
        canWrite && runNeedsAttention(row) ? (
          <div className="flex flex-wrap gap-2">
            {row.status === 'due' || row.status === 'failed' ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onRun(row.id, 'generate');
                  }}
                >
                  {row.status === 'failed' ? recurringText('runRetry') : recurringText('runCreate')}
                </Button>
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => {
                    onRun(row.id, 'skip');
                  }}
                >
                  {recurringText('runSkip')}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="quiet"
                onClick={() => {
                  onRun(row.id, 'acknowledge');
                }}
              >
                {recurringText('runAcknowledge')}
              </Button>
            )}
          </div>
        ) : null,
      nowrap: true,
      stack: false,
    },
  ];

  return (
    <>
      <DetailPage
        banner={banner}
        header={
          <PageHeader
            context={
              <PageHeaderCrumbs
                items={[
                  {
                    label: recurringText('listTitle'),
                    asChild: true as const,
                    children: <Link to="/recurring" />,
                  },
                  { label: template.content.subject ?? recurringText('noSubject') },
                ]}
              />
            }
            title={template.content.subject ?? recurringText('noSubject')}
            status={<StatusBadge status={badge.status}>{recurringText(badge.text)}</StatusBadge>}
            subtitle={scheduleText(schedule)}
            aside={
              canWrite && template.status !== 'ended' ? (
                <PageHeaderAside
                  actions={
                    <>
                      <Menu
                        align="end"
                        trigger={
                          <IconButton icon={MoreHorizontal} label={recurringText('moreActions')} />
                        }
                      >
                        {active ? (
                          <Menu.Item
                            icon={Pause}
                            onSelect={() => {
                              run('pause');
                            }}
                          >
                            {recurringText('pause')}
                          </Menu.Item>
                        ) : (
                          <Menu.Item
                            icon={Play}
                            onSelect={() => {
                              run('resume');
                            }}
                          >
                            {recurringText('resume')}
                          </Menu.Item>
                        )}
                        <Menu.Separator />
                        <Menu.Item
                          icon={Square}
                          onSelect={() => {
                            setEnding(true);
                          }}
                        >
                          {recurringText('end')}
                        </Menu.Item>
                      </Menu>
                      <Button variant="secondary" icon={Pencil} asChild>
                        <Link to="/recurring/$templateId/edit" params={{ templateId: template.id }}>
                          {recurringText('edit')}
                        </Link>
                      </Button>
                      {active ? (
                        <Button
                          variant="primary"
                          icon={Plus}
                          loading={generate.isPending}
                          title={recurringText('generateNowHint')}
                          onClick={generateNow}
                        >
                          {recurringText('generateNow')}
                        </Button>
                      ) : null}
                    </>
                  }
                />
              ) : undefined
            }
          />
        }
        primary={
          <Card title={recurringText('runsTitle')}>
            {runs.data && runs.data.items.length === 0 ? (
              <Card.Section>
                <p className="text-meta text-muted m-0">{recurringText('runsEmpty')}</p>
              </Card.Section>
            ) : (
              <Card.Section>
                <DataTable
                  label={recurringText('runsTableLabel')}
                  columns={columns}
                  data={runs.data?.items ?? []}
                  getRowId={(row) => row.id}
                  state={
                    runs.isPending
                      ? { kind: 'loading', what: recurringText('runsTitle') }
                      : runs.isError
                        ? {
                            kind: 'retry',
                            message: recurringText('loadFailedTitle'),
                            onRetry: () => {
                              void runs.refetch();
                            },
                          }
                        : { kind: 'ready' }
                  }
                />
              </Card.Section>
            )}
          </Card>
        }
        secondary={
          <div className="flex flex-col gap-6">
            <Card title={recurringText('factsTitle')}>
              <Card.Section>
                <KeyValueList aria-label={recurringText('factsTitle')} items={facts} />
              </Card.Section>
            </Card>
            {active ? (
              <Card title={recurringText('previewTitle')}>
                <Card.Section>
                  <UpcomingDates
                    dates={template.upcoming.map((occurrence) => ({
                      date: occurrence.date,
                      start: occurrence.servicePeriodStart,
                      end: occurrence.servicePeriodEnd,
                    }))}
                  />
                </Card.Section>
              </Card>
            ) : null}
          </div>
        }
      />

      <Dialog open={ending} onOpenChange={setEnding}>
        <DialogContent
          busy={action.isPending}
          tone="critical"
          title={recurringText('endTitle')}
          description={recurringText('endText')}
          footer={
            <DialogFooter
              tone="critical"
              confirm={{
                label: recurringText('endConfirm'),
                loading: action.isPending,
                onClick: () => {
                  run('end');
                },
              }}
            />
          }
        />
      </Dialog>
    </>
  );
}
