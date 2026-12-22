// Webhooks (PLT-11, owners only): target and events, a notice when one is paused after failures,
// test, pause/resume, rotate the secret, delete, and the delivery protocol. The signing secret is
// shown once – after creating or rotating – and dropped when the dialog closes.
import {
  WEBHOOK_EVENT_TYPES,
  webhookTargetErrorDetailsSchema,
  type Webhook,
  type WebhookDelivery,
  type WebhookEventType,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { MoreHorizontal, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isApiError, useApiClient } from '../../../api/index.ts';
import { apiErrorNotice, FormBanner, type ErrorNotice } from '../../../forms/index.ts';
import {
  Badge,
  Banner,
  Button,
  Card,
  Checkbox,
  CodeActions,
  CodeBox,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
  IconButton,
  Menu,
  Sheet,
  SheetContent,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import {
  apiAccessText,
  failureText,
  targetRejectionText,
  type ApiAccessMessageKey,
} from './api-access.messages.ts';
import {
  deliveriesOptions,
  useCreateWebhook,
  useWebhookAction,
  webhooksOptions,
  type WebhookAction,
} from './requests.ts';

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

/** The events grouped by their area, in the order of the contract. */
const EVENT_GROUPS: readonly { label: ApiAccessMessageKey; prefix: string }[] = [
  { label: 'groupContacts', prefix: 'contact.' },
  { label: 'groupProducts', prefix: 'product.' },
  { label: 'groupInvoices', prefix: 'invoice.' },
  { label: 'groupCorrections', prefix: 'correction.' },
  { label: 'groupReceipts', prefix: 'receipt.' },
  { label: 'groupBank', prefix: 'bank.' },
];

type Pending = { kind: 'delete' | 'rotate'; webhook: Webhook };

const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export function WebhooksCard() {
  const client = useApiClient();
  const query = useQuery(webhooksOptions(client));
  const action = useWebhookAction();
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [log, setLog] = useState<Webhook | null>(null);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);

  const run = (webhook: Webhook, kind: WebhookAction, done: ApiAccessMessageKey | null) => {
    action.mutate(
      { id: webhook.id, action: kind },
      {
        onSuccess: (result) => {
          setPending(null);
          setNotice(null);
          if (result.rotated) setSecret(result.rotated.secret);
          if (done) toast({ tone: 'positive', title: apiAccessText(done) });
        },
        onError: (error) => {
          setPending(null);
          setNotice(apiErrorNotice(error));
        },
      },
    );
  };

  const columns = useMemo<DataTableColumn<Webhook>[]>(
    () => [
      {
        key: 'target',
        header: apiAccessText('colTarget'),
        cell: (row) => (
          <span className="flex flex-col">
            <span className="font-semibold break-all">{row.url}</span>
            {row.description ? (
              <span className="text-meta text-muted">{row.description}</span>
            ) : null}
          </span>
        ),
      },
      {
        key: 'events',
        header: apiAccessText('colEvents'),
        cell: (row) => apiAccessText('eventCount', { count: row.events.length }),
        nowrap: true,
      },
      {
        key: 'success',
        header: apiAccessText('colLastSuccess'),
        cell: (row) =>
          row.lastSuccessAt ? when.format(new Date(row.lastSuccessAt)) : apiAccessText('never'),
        nowrap: true,
      },
      {
        key: 'status',
        header: apiAccessText('colStatus'),
        cell: (row) =>
          row.status === 'active' ? (
            <Badge tone="positive">{apiAccessText('hookActive')}</Badge>
          ) : (
            <Badge tone="warning">
              {row.pausedReason === 'failures'
                ? apiAccessText('hookPausedFailures', { count: row.consecutiveFailures })
                : apiAccessText('hookPaused')}
            </Badge>
          ),
        nowrap: true,
      },
    ],
    [],
  );

  return (
    <Card
      title={apiAccessText('webhooksTitle')}
      meta={
        <Button
          variant="primary"
          size="sm"
          icon={Plus}
          onClick={() => {
            setCreating(true);
          }}
        >
          {apiAccessText('createWebhook')}
        </Button>
      }
    >
      <Card.Section>
        <p className="m-0 text-muted">{apiAccessText('webhooksText')}</p>
        <FormBanner notice={notice} />
        <QueryBoundary query={query} what={apiAccessText('loading')}>
          {({ items }) => (
            <>
              {items.some((hook) => hook.pausedReason === 'failures') ? (
                <Banner variant="inline" tone="warning" title={apiAccessText('pausedTitle')}>
                  {apiAccessText('pausedText')}
                </Banner>
              ) : null}
              <DataTable
                label={apiAccessText('webhooksTitle')}
                columns={columns}
                data={items}
                getRowId={(row) => row.id}
                state={
                  items.length === 0
                    ? {
                        kind: 'empty',
                        title: apiAccessText('webhooksEmpty'),
                        description: apiAccessText('webhooksEmptyText'),
                      }
                    : { kind: 'ready' }
                }
                rowActions={{
                  visible: 'always',
                  render: (row) => (
                    <Menu
                      align="end"
                      trigger={
                        <IconButton
                          icon={MoreHorizontal}
                          label={apiAccessText('actionsLabel', { url: hostOf(row.url) })}
                        />
                      }
                    >
                      <Menu.Item
                        onSelect={() => {
                          run(row, 'test', 'tested');
                        }}
                      >
                        {apiAccessText('actionTest')}
                      </Menu.Item>
                      {row.status === 'active' ? (
                        <Menu.Item
                          onSelect={() => {
                            run(row, 'pause', 'paused');
                          }}
                        >
                          {apiAccessText('actionPause')}
                        </Menu.Item>
                      ) : (
                        <Menu.Item
                          onSelect={() => {
                            run(row, 'resume', 'resumed');
                          }}
                        >
                          {apiAccessText('actionResume')}
                        </Menu.Item>
                      )}
                      <Menu.Item
                        onSelect={() => {
                          setLog(row);
                        }}
                      >
                        {apiAccessText('actionLog')}
                      </Menu.Item>
                      <Menu.Item
                        onSelect={() => {
                          setPending({ kind: 'rotate', webhook: row });
                        }}
                      >
                        {apiAccessText('actionRotateMenu')}
                      </Menu.Item>
                      <Menu.Item
                        tone="critical"
                        onSelect={() => {
                          setPending({ kind: 'delete', webhook: row });
                        }}
                      >
                        {apiAccessText('actionDeleteMenu')}
                      </Menu.Item>
                    </Menu>
                  ),
                }}
              />
            </>
          )}
        </QueryBoundary>
      </Card.Section>

      <Dialog variant="form" open={creating} onOpenChange={setCreating}>
        {creating ? (
          <CreateWebhookDialog
            onCreated={(created) => {
              setCreating(false);
              setSecret(created);
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <DialogContent
          title={apiAccessText(pending?.kind === 'rotate' ? 'rotateTitle' : 'deleteTitle')}
          description={
            pending?.kind === 'rotate'
              ? apiAccessText('rotateText')
              : apiAccessText('deleteText', { url: pending ? hostOf(pending.webhook.url) : '' })
          }
          tone="critical"
          busy={action.isPending}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={apiAccessText('cancel')}
              confirm={{
                label: apiAccessText(pending?.kind === 'rotate' ? 'rotate' : 'actionDelete'),
                loading: action.isPending,
                onClick: () => {
                  if (!pending) return;
                  if (pending.kind === 'rotate') run(pending.webhook, 'rotate', null);
                  else run(pending.webhook, 'delete', 'deleted');
                },
              }}
            />
          }
        />
      </Dialog>

      <Dialog
        open={secret !== null}
        onOpenChange={(open) => {
          if (!open) setSecret(null);
        }}
      >
        <DialogContent
          title={apiAccessText('secretTitle')}
          description={apiAccessText('secretText')}
          footer={
            <DialogFooter
              cancelLabel={apiAccessText('cancel')}
              confirm={{
                label: apiAccessText('done'),
                onClick: () => {
                  setSecret(null);
                },
              }}
            />
          }
        >
          {secret !== null ? (
            <CodeBox title={apiAccessText('secretTitle')} headingLevel={3}>
              <code className="text-code select-all break-all tracking-code">{secret}</code>
              <CodeActions
                copyText={secret}
                copyLabel={apiAccessText('copy')}
                copiedLabel={apiAccessText('copied')}
                onCopyFailed={() => {
                  toast({ tone: 'critical', title: apiAccessText('copyFailed') });
                }}
              />
            </CodeBox>
          ) : null}
        </DialogContent>
      </Dialog>

      <Sheet
        open={log !== null}
        onOpenChange={(open) => {
          if (!open) setLog(null);
        }}
      >
        {log !== null ? <DeliveryLog webhook={log} /> : null}
      </Sheet>
    </Card>
  );
}

const FORM_ID = 'create-webhook-form';

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function CreateWebhookDialog({ onCreated }: { onCreated: (secret: string) => void }) {
  const [url, setUrl] = useState('https://');
  const [description, setDescription] = useState('');
  const [events, setEvents] = useState<readonly WebhookEventType[]>([]);
  const [errors, setErrors] = useState<{ url?: string; events?: string }>({});
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const create = useCreateWebhook();

  const submit = () => {
    const target = url.trim();
    const valid = isHttpsUrl(target);
    const next = {
      ...(valid ? {} : { url: apiAccessText('urlInvalid') }),
      ...(events.length === 0 ? { events: apiAccessText('eventsRequired') } : {}),
    };
    setErrors(next);
    setNotice(null);
    if (next.url || next.events) return;
    create.mutate(
      { url: target, description: description.trim() || null, events: [...events] },
      {
        onSuccess: (result) => {
          toast({ tone: 'positive', title: apiAccessText('createWebhook') });
          onCreated(result.secret);
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'WEBHOOK_TARGET_REJECTED') {
            const details = webhookTargetErrorDetailsSchema.safeParse(error.details);
            setErrors({
              url: details.success
                ? targetRejectionText(details.data.reason)
                : apiAccessText('urlInvalid'),
            });
          } else if (isApiError(error) && error.code === 'WEBHOOK_LIMIT_REACHED') {
            setNotice({ title: apiAccessText('webhookLimit') });
          } else {
            setNotice(apiErrorNotice(error));
          }
        },
      },
    );
  };

  return (
    <DialogContent
      title={apiAccessText('webhookTitle')}
      busy={create.isPending}
      footer={
        <DialogFooter
          cancelLabel={apiAccessText('cancel')}
          confirm={{
            label: apiAccessText('createWebhook'),
            loading: create.isPending,
            type: 'submit',
            form: FORM_ID,
          }}
        />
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
          label={apiAccessText('fieldUrl')}
          hint={apiAccessText('fieldUrlHint')}
          error={errors.url}
          required
        >
          <Input
            type="url"
            value={url}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setUrl(event.target.value);
            }}
          />
        </FormField>
        <FormField label={apiAccessText('fieldDescription')}>
          <Input
            value={description}
            maxLength={200}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </FormField>
        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="mb-2 font-semibold">{apiAccessText('fieldEvents')}</legend>
          {EVENT_GROUPS.map((group) => (
            <div key={group.prefix} className="flex flex-col gap-1">
              <span className="text-caps text-hint">{apiAccessText(group.label)}</span>
              {WEBHOOK_EVENT_TYPES.filter((type) => type.startsWith(group.prefix)).map((type) => (
                <Checkbox
                  key={type}
                  label={<code className="text-code">{type}</code>}
                  checked={events.includes(type)}
                  onCheckedChange={(checked) => {
                    setEvents((current) =>
                      WEBHOOK_EVENT_TYPES.filter((entry) =>
                        entry === type ? checked : current.includes(entry),
                      ),
                    );
                  }}
                />
              ))}
            </div>
          ))}
          {errors.events ? (
            <p role="alert" className="text-meta m-0 text-status-critical">
              {errors.events}
            </p>
          ) : null}
        </fieldset>
      </form>
    </DialogContent>
  );
}

const DELIVERY_STATUS: Record<
  WebhookDelivery['status'],
  { tone: 'positive' | 'neutral' | 'critical'; text: ApiAccessMessageKey }
> = {
  succeeded: { tone: 'positive', text: 'deliverySucceeded' },
  pending: { tone: 'neutral', text: 'deliveryPending' },
  failed: { tone: 'critical', text: 'deliveryFailed' },
};

const deliveryColumns: DataTableColumn<WebhookDelivery>[] = [
  {
    key: 'event',
    header: apiAccessText('colEvent'),
    cell: (row) => <code className="text-code">{row.eventType}</code>,
  },
  {
    key: 'time',
    header: apiAccessText('colTime'),
    cell: (row) => when.format(new Date(row.lastAttemptAt ?? row.createdAt)),
    nowrap: true,
  },
  {
    key: 'attempts',
    header: apiAccessText('colAttempts'),
    cell: (row) => String(row.attempts),
    nowrap: true,
  },
  {
    key: 'result',
    header: apiAccessText('colResult'),
    cell: (row) => (
      <span className="flex flex-col gap-1">
        <Badge tone={DELIVERY_STATUS[row.status].tone}>
          {apiAccessText(DELIVERY_STATUS[row.status].text)}
        </Badge>
        {row.failureKind ? (
          <span className="text-meta text-muted">
            {failureText(row.failureKind, row.responseStatus)}
          </span>
        ) : null}
      </span>
    ),
  },
];

function DeliveryLog({ webhook }: { webhook: Webhook }) {
  const client = useApiClient();
  const query = useQuery(deliveriesOptions(client, webhook.id));
  return (
    <SheetContent title={apiAccessText('logTitle')} meta={hostOf(webhook.url)}>
      <QueryBoundary query={query} what={apiAccessText('logLoading')}>
        {({ items }) => (
          <DataTable
            label={apiAccessText('logTitle')}
            columns={deliveryColumns}
            data={items}
            getRowId={(row) => row.id}
            density="compact"
            state={
              items.length === 0
                ? { kind: 'empty', title: apiAccessText('logEmpty'), description: '' }
                : { kind: 'ready' }
            }
          />
        )}
      </QueryBoundary>
    </SheetContent>
  );
}
