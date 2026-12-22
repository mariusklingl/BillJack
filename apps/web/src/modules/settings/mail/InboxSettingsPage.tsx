// Posteingang (MAIL-08): which folders of the mailbox BillJack reads, whether
// and how often, and how the last read went. Reading only – the page says so. The credentials
// are those of "E-Mail-Versand"; without IMAP access there is nothing to set up here. The setting
// "Absender" filters mail of senders that are no contact (a flood filter, no proof of origin);
// the last run says what was filtered or left waiting.
import {
  INBOX_DEFAULT_SENDER_FILTER,
  INBOX_INTERVALS,
  INBOX_SENDER_FILTERS,
  type InboxInterval,
  type InboxSenderFilter,
  type InboxSettings,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleCheck, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { isApiError, useApiClient } from '../../../api/index.ts';
import {
  Banner,
  Button,
  FormField,
  FormSection,
  FormSectionStatus,
  Input,
  Select,
  Switch,
  toast,
} from '../../../ui/index.ts';
import { mailFailureText } from '../../delivery/public.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { inboxSettingsOptions, useFetchInbox, useSaveInboxSettings } from './inbox-api.ts';
import { inboxSettingsText } from './inbox.messages.ts';

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

const SENDER_FILTER_OPTIONS = [
  { value: 'all', label: inboxSettingsText('senderFilterAll') },
  { value: 'known_contacts', label: inboxSettingsText('senderFilterKnown') },
] satisfies { value: InboxSenderFilter; label: string }[];

const senderFilterOf = (value: string): InboxSenderFilter =>
  INBOX_SENDER_FILTERS.find((filter) => filter === value) ?? INBOX_DEFAULT_SENDER_FILTER;

const INTERVAL_OPTIONS = INBOX_INTERVALS.map((minutes) => ({
  value: String(minutes),
  label:
    minutes >= 60
      ? inboxSettingsText('intervalHours', { count: minutes / 60 })
      : inboxSettingsText('intervalOption', { count: minutes }),
}));

export function InboxSettingsPage() {
  const client = useApiClient();
  const query = useQuery(inboxSettingsOptions(client));
  return (
    <SettingsFrame title={inboxSettingsText('title')} lead={inboxSettingsText('lead')}>
      <QueryBoundary query={query} what={inboxSettingsText('loading')}>
        {(settings) =>
          settings.imapAvailable ? (
            // A saved change gives the form fresh values.
            <InboxForm key={settings.mailbox?.updatedAt ?? 'new'} settings={settings} />
          ) : (
            <Banner variant="inline" tone="info" title={inboxSettingsText('imapMissingTitle')}>
              {inboxSettingsText('imapMissingText')}{' '}
              <Link to="/settings/mail">{inboxSettingsText('imapMissingLink')}</Link>
            </Banner>
          )
        }
      </QueryBoundary>
    </SettingsFrame>
  );
}

/** Folder names as typed: split at commas, trimmed, empty ones left out. */
const splitFolders = (text: string): string[] =>
  text
    .split(',')
    .map((folder) => folder.trim())
    .filter((folder) => folder !== '');

function folderError(folders: readonly string[]): string | null {
  if (folders.length === 0) return inboxSettingsText('foldersRequired');
  if (folders.length > 5) return inboxSettingsText('foldersTooMany');
  if (new Set(folders).size !== folders.length) return inboxSettingsText('foldersTwice');
  return null;
}

function valuesOf(settings: InboxSettings) {
  return {
    enabled: settings.mailbox?.enabled ?? false,
    folders: (settings.mailbox?.folders ?? ['INBOX']).join(', '),
    interval: String(settings.mailbox?.intervalMinutes ?? 15),
    senderFilter: settings.mailbox?.senderFilter ?? INBOX_DEFAULT_SENDER_FILTER,
  };
}

function StatusBanner({ settings }: { settings: InboxSettings }) {
  const { status } = settings;
  if (status.lastFailure !== null) {
    const detail = status.lastFailure.detail
      ? ` ${inboxSettingsText('serverAnswer', { detail: status.lastFailure.detail })}`
      : '';
    return (
      <Banner variant="inline" tone="critical" title={inboxSettingsText('statusFailed')}>
        {mailFailureText(status.lastFailure.kind) + detail}
      </Banner>
    );
  }
  const lines = [
    status.lastSuccessAt
      ? inboxSettingsText('statusSuccess', { date: when.format(new Date(status.lastSuccessAt)) })
      : status.lastFetchAt
        ? inboxSettingsText('statusLast', { date: when.format(new Date(status.lastFetchAt)) })
        : inboxSettingsText('statusNever'),
    ...(status.filteredLastRun > 0
      ? [inboxSettingsText('runFiltered', { count: status.filteredLastRun })]
      : []),
    ...(status.deferredLastRun > 0
      ? [inboxSettingsText('runDeferred', { count: status.deferredLastRun })]
      : []),
    ...(status.pending ? [inboxSettingsText('statusPending')] : []),
  ];
  return (
    <Banner variant="inline" tone="info" title={inboxSettingsText('statusTitle')}>
      {lines.join(' ')} <Link to="/receipts/inbox">{inboxSettingsText('toInbox')}</Link>
    </Banner>
  );
}

function InboxForm({ settings }: { settings: InboxSettings }) {
  const save = useSaveInboxSettings();
  const fetchNow = useFetchInbox();
  const [values, setValues] = useState(() => valuesOf(settings));
  const [error, setError] = useState<string | null>(null);
  const saved = valuesOf(settings);
  const dirty =
    values.enabled !== saved.enabled ||
    values.folders !== saved.folders ||
    values.interval !== saved.interval ||
    values.senderFilter !== saved.senderFilter;
  const canFetch = settings.mailbox?.enabled === true && !dirty;

  const onSubmit = async () => {
    const folders = splitFolders(values.folders);
    const problem = folderError(folders);
    setError(problem);
    if (problem !== null) return;
    try {
      await save.mutateAsync({
        enabled: values.enabled,
        folders,
        intervalMinutes: Number(values.interval) as InboxInterval,
        senderFilter: values.senderFilter,
      });
      toast({ tone: 'positive', title: inboxSettingsText('saved') });
    } catch (failure) {
      if (isApiError(failure) && failure.code === 'VALIDATION_FAILED') {
        setError(inboxSettingsText('foldersRequired'));
        return;
      }
      toast({ tone: 'critical', title: inboxSettingsText('saveFailed') });
    }
  };

  return (
    <form
      noValidate
      aria-label={inboxSettingsText('title')}
      className="m-0 flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <StatusBanner settings={settings} />
      <FormSection
        variant="settings"
        title={inboxSettingsText('sectionTitle')}
        description={inboxSettingsText('sectionDescription')}
        columns="2"
        footer={
          <>
            <FormSectionStatus state={dirty ? 'dirty' : 'saved'}>
              {canFetch ? '' : inboxSettingsText('fetchDisabled')}
            </FormSectionStatus>
            <Button
              variant="secondary"
              icon={RefreshCw}
              loading={fetchNow.isPending}
              aria-disabled={canFetch ? undefined : true}
              onClick={() => {
                if (!canFetch) return;
                fetchNow.mutate(undefined, {
                  onSuccess: () => {
                    toast({
                      tone: 'positive',
                      title: inboxSettingsText('fetchQueued'),
                      description: inboxSettingsText('fetchQueuedText'),
                    });
                  },
                  onError: () => {
                    toast({ tone: 'critical', title: inboxSettingsText('statusFailed') });
                  },
                });
              }}
            >
              {inboxSettingsText('fetchNow')}
            </Button>
            <Button type="submit" variant="primary" icon={CircleCheck} loading={save.isPending}>
              {inboxSettingsText('save')}
            </Button>
          </>
        }
      >
        <Switch
          className="col-span-full"
          layout="between"
          label={inboxSettingsText('enabled')}
          description={inboxSettingsText('enabledHint')}
          checked={values.enabled}
          onCheckedChange={(enabled) => {
            setValues((current) => ({ ...current, enabled }));
          }}
        />
        <FormField
          label={inboxSettingsText('folders')}
          hint={inboxSettingsText('foldersHint')}
          error={error ?? undefined}
          required
        >
          <Input
            spellCheck={false}
            autoComplete="off"
            value={values.folders}
            onChange={(event) => {
              const folders = event.target.value;
              setValues((current) => ({ ...current, folders }));
            }}
          />
        </FormField>
        <FormField label={inboxSettingsText('interval')}>
          <Select
            options={INTERVAL_OPTIONS}
            value={values.interval}
            onValueChange={(interval) => {
              setValues((current) => ({ ...current, interval }));
            }}
          />
        </FormField>
        <FormField
          className="col-span-full"
          label={inboxSettingsText('senderFilter')}
          hint={inboxSettingsText('senderFilterHint')}
        >
          <Select
            options={SENDER_FILTER_OPTIONS}
            value={values.senderFilter}
            onValueChange={(value) => {
              setValues((current) => ({ ...current, senderFilter: senderFilterOf(value) }));
            }}
          />
        </FormField>
      </FormSection>
      {settings.filtered.length > 0 ? <FilteredList settings={settings} /> : null}
    </form>
  );
}

/** What the sender filter held back lately: domain and short subject, shown as plain text. */
function FilteredList({ settings }: { settings: InboxSettings }) {
  return (
    <FormSection
      variant="settings"
      title={inboxSettingsText('filteredTitle')}
      description={inboxSettingsText('filteredDescription')}
    >
      <ul
        aria-label={inboxSettingsText('filteredLabel')}
        className="m-0 flex list-none flex-col gap-1 p-0 text-body"
      >
        {settings.filtered.map((mail, index) => (
          <li key={`${mail.receivedAt}-${String(index)}`} className="break-words">
            {inboxSettingsText('filteredLine', {
              date: when.format(new Date(mail.receivedAt)),
              domain: mail.senderDomain ?? inboxSettingsText('filteredNoDomain'),
              subject: mail.subject ?? inboxSettingsText('filteredNoSubject'),
            })}
          </li>
        ))}
      </ul>
    </FormSection>
  );
}
