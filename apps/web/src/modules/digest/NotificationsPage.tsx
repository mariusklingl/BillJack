// Profil › Benachrichtigungen: the weekly brief into one's own mailbox. A
// person changes only their own setting. It is off until switched on, and cannot be switched on
// while the instance has no mail server. The probe mail goes to the sign-in address only.
import {
  digestFailureSchema,
  type DigestLastRun,
  type DigestSettings,
  type DigestSettingsInput,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { isApiError, useApiClient } from '../../api/index.ts';
import {
  Banner,
  Button,
  Card,
  FormField,
  PageHeader,
  Select,
  Skeleton,
  SkeletonStatus,
  Switch,
  toast,
} from '../../ui/index.ts';
import { digestSettingsOptions, useSaveDigestSettings, useSendDigestProbe } from './api.ts';
import { digestText } from './digest.messages.ts';

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

const retryDetails = z.object({ retryAfterSeconds: z.number().int() });

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const WEEKDAY_KEYS = [
  'weekday1',
  'weekday2',
  'weekday3',
  'weekday4',
  'weekday5',
  'weekday6',
  'weekday7',
] as const;

/** `2027-W23` → "Woche 23/2027", `2027-06` → "Monat 06/2027". */
export function periodLabel(period: string): string {
  const week = /^(\d{4})-W(\d{2})$/.exec(period);
  if (week) return digestText('periodWeek', { week: week[2] ?? '', year: week[1] ?? '' });
  const [year = '', month = ''] = period.split('-');
  return digestText('periodMonth', { month, year });
}

export function NotificationsPage() {
  const client = useApiClient();
  const query = useQuery(digestSettingsOptions(client));
  return (
    <div className="flex max-w-content-text flex-col gap-6">
      <PageHeader
        title={digestText('title')}
        subtitle={<span className="text-body text-muted">{digestText('lead')}</span>}
      />
      {query.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-4">
          <SkeletonStatus>{digestText('loading')}</SkeletonStatus>
          <Skeleton shape="block" />
        </div>
      ) : query.isError ? (
        <Banner
          tone="critical"
          title={digestText('loadFailed')}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void query.refetch();
              }}
            >
              {digestText('retry')}
            </Button>
          }
        >
          {digestText('loadFailedText')}
        </Banner>
      ) : (
        // A saved setting starts the form anew.
        <DigestCard key={query.data.updatedAt ?? 'new'} settings={query.data} />
      )}
    </div>
  );
}

function DigestCard({ settings }: { settings: DigestSettings }) {
  const [draft, setDraft] = useState<DigestSettingsInput>({
    enabled: settings.enabled,
    cadence: settings.cadence,
    weekday: settings.weekday,
    withAmounts: settings.withAmounts,
    sendEmpty: settings.sendEmpty,
  });
  const save = useSaveDigestSettings();
  const probe = useSendDigestProbe();
  const change = (patch: Partial<DigestSettingsInput>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };

  const submit = () => {
    save.mutate(draft, {
      onSuccess: () => {
        toast({ tone: 'positive', title: digestText('saved') });
      },
      onError: (error) => {
        toast({
          tone: 'critical',
          title:
            isApiError(error) && error.code === 'DIGEST_MAIL_UNAVAILABLE'
              ? digestText('mailUnavailable')
              : digestText('saveFailed'),
          ...(isApiError(error) && error.code === 'DIGEST_MAIL_UNAVAILABLE'
            ? {}
            : { description: digestText('saveFailedText') }),
        });
      },
    });
  };

  const askProbe = () => {
    probe.mutate(undefined, {
      onSuccess: () => {
        toast({
          tone: 'positive',
          title: digestText('probeQueued'),
          description: digestText('probeQueuedText'),
        });
      },
      onError: (error) => {
        if (isApiError(error) && error.code === 'RATE_LIMITED') {
          const details = retryDetails.safeParse(error.details);
          toast({
            tone: 'info',
            title: digestText('probeTooSoon'),
            description: details.success
              ? digestText('probeWait', { seconds: details.data.retryAfterSeconds })
              : digestText('probeTooSoonText'),
          });
          return;
        }
        toast({
          tone: 'critical',
          title:
            isApiError(error) && error.code === 'DIGEST_MAIL_UNAVAILABLE'
              ? digestText('mailUnavailable')
              : digestText('probeFailed'),
        });
      },
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {settings.mailAvailable ? null : (
        <Banner variant="inline" tone="warning" title={digestText('noMailTitle')}>
          {digestText('noMailText')}
        </Banner>
      )}
      {settings.lastRun?.status === 'failed' ? <FailureBanner run={settings.lastRun} /> : null}
      <form
        noValidate
        aria-label={digestText('cardTitle')}
        className="m-0"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Card
          title={digestText('cardTitle')}
          footer={
            <>
              <Button
                type="button"
                variant="secondary"
                icon={MailCheck}
                loading={probe.isPending}
                disabled={!settings.mailAvailable}
                onClick={askProbe}
              >
                {digestText('probe')}
              </Button>
              <Button type="submit" variant="primary" loading={save.isPending}>
                {digestText('save')}
              </Button>
            </>
          }
        >
          <Card.Section>
            <p className="m-0 text-muted">{digestText('cardLead')}</p>
            <div className="flex flex-col gap-4">
              <Switch
                layout="between"
                label={digestText('enabled')}
                description={digestText('enabledHint')}
                checked={draft.enabled}
                // Off stays possible: only switching on needs a mail server.
                disabled={!settings.mailAvailable && !draft.enabled}
                onCheckedChange={(checked) => {
                  change({ enabled: checked });
                }}
              />
              <FormField label={digestText('cadence')}>
                <Select
                  options={[
                    { value: 'weekly', label: digestText('cadenceWeekly') },
                    { value: 'monthly', label: digestText('cadenceMonthly') },
                  ]}
                  value={draft.cadence}
                  onValueChange={(value) => {
                    change({ cadence: value === 'monthly' ? 'monthly' : 'weekly' });
                  }}
                />
              </FormField>
              {draft.cadence === 'weekly' ? (
                <FormField label={digestText('weekday')}>
                  <Select
                    options={WEEKDAYS.map((day) => ({
                      value: String(day),
                      label: digestText(WEEKDAY_KEYS[day - 1] ?? 'weekday1'),
                    }))}
                    value={String(draft.weekday)}
                    onValueChange={(value) => {
                      change({ weekday: Number(value) });
                    }}
                  />
                </FormField>
              ) : null}
              <Switch
                layout="between"
                label={digestText('withAmounts')}
                description={digestText('withAmountsHint')}
                checked={draft.withAmounts}
                onCheckedChange={(checked) => {
                  change({ withAmounts: checked });
                }}
              />
              <Switch
                layout="between"
                label={digestText('sendEmpty')}
                description={digestText('sendEmptyHint')}
                checked={draft.sendEmpty}
                onCheckedChange={(checked) => {
                  change({ sendEmpty: checked });
                }}
              />
              {settings.lastRun ? (
                <p className="m-0 text-meta text-muted">
                  {digestText('lastRun')}: {lastRunText(settings.lastRun)}
                </p>
              ) : null}
            </div>
          </Card.Section>
        </Card>
      </form>
    </div>
  );
}

function lastRunText(run: DigestLastRun): string {
  const params = { period: periodLabel(run.period), when: when.format(new Date(run.ranAt)) };
  if (run.status === 'sent') return digestText('lastRunSent', params);
  if (run.status === 'skipped_empty') return digestText('lastRunSkipped', params);
  return digestText('lastRunFailed', params);
}

function FailureBanner({ run }: { run: DigestLastRun }) {
  const failure = digestFailureSchema.safeParse(run.failure);
  return (
    <Banner variant="inline" tone="warning" title={digestText('failedTitle')}>
      {failure.success && failure.data === 'mail_unavailable'
        ? digestText('failedMailUnavailable')
        : digestText('failedDelivery')}
    </Banner>
  );
}
