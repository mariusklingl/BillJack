// E-Mail-Versand (MAIL-01, MAIL-06): the own mailbox of the workspace. Passwords go in once and
// are never shown again ("gespeichert" only); an empty password field keeps the stored one.
// "Verbindung testen" signs in at SMTP (and IMAP) and says in German what went wrong.
import {
  mailHostRejectedErrorDetailsSchema,
  type MailAccount,
  type MailAccountTestResponse,
  type MailSecurity,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, PlugZap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller } from 'react-hook-form';
import { isApiError, useApiClient } from '../../../api/index.ts';
import { applyApiError, FormBanner, useApiForm, type ErrorNotice } from '../../../forms/index.ts';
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
import { mailAccountOptions, useSaveMailAccount, useTestMailAccount } from './api.ts';
import {
  defaultPort,
  mailFormDefaults,
  mailFormSchema,
  mailRequest,
  SERVER_FIELD,
  type MailFormInput,
} from './mail-form.ts';
import { mailText } from './mail.messages.ts';

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

export function MailSettingsPage() {
  const client = useApiClient();
  const query = useQuery(mailAccountOptions(client));
  return (
    <SettingsFrame title={mailText('title')} lead={mailText('lead')}>
      <QueryBoundary query={query} what={mailText('loading')}>
        {({ account }) => <MailForm account={account} />}
      </QueryBoundary>
    </SettingsFrame>
  );
}

function StatusBanner({ account }: { account: MailAccount | null }) {
  if (account === null) {
    return (
      <Banner variant="inline" tone="info" title={mailText('statusNone')}>
        {mailText('statusNoneText')}
      </Banner>
    );
  }
  if (account.verifiedAt === null) {
    return (
      <Banner variant="inline" tone="warning" title={mailText('statusUntested')}>
        {mailText('statusUntestedText')}
      </Banner>
    );
  }
  return (
    <Banner
      variant="inline"
      tone="info"
      title={mailText('statusVerified', { date: when.format(new Date(account.verifiedAt)) })}
    >
      {mailText('statusVerifiedText')}
    </Banner>
  );
}

/** The German result of a failed connection test, one line per server. */
function testNotice(result: MailAccountTestResponse): ErrorNotice {
  const lines: string[] = [];
  const add = (label: 'testSmtp' | 'testImap', failure: MailAccountTestResponse['smtp']) => {
    if (failure.ok || failure.failure === null) return;
    const detail = failure.failure.detail
      ? ` ${mailText('serverAnswer', { detail: failure.failure.detail })}`
      : '';
    lines.push(mailText(label, { text: mailFailureText(failure.failure.kind) }) + detail);
  };
  add('testSmtp', result.smtp);
  if (result.imap) add('testImap', result.imap);
  return { title: mailText('testFailed'), text: lines.join(' ') };
}

const SECURITY_OPTIONS = (['tls', 'starttls', 'none'] as const).map((value) => ({
  value,
  label: mailText(
    value === 'tls' ? 'securityTls' : value === 'starttls' ? 'securityStarttls' : 'securityNone',
  ),
}));

function MailForm({ account }: { account: MailAccount | null }) {
  const form = useApiForm(mailFormSchema, mailFormDefaults(account));
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const save = useSaveMailAccount();
  const test = useTestMailAccount();
  const { errors, isDirty } = form.formState;
  const { reset } = form;
  useEffect(() => {
    reset(mailFormDefaults(account));
  }, [account, reset]);

  const imapEnabled = form.watch('imapEnabled');
  const smtpSecurity = form.watch('smtpSecurity');
  const imapSecurity = form.watch('imapSecurity');

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await save.mutateAsync(mailRequest(values));
      toast({ tone: 'positive', title: mailText('saved'), description: mailText('savedText') });
    } catch (error) {
      setNotice(placeError(error));
    }
  });

  /** Puts a refusal of the server at the field it concerns. */
  const placeError = (error: unknown): ErrorNotice | null => {
    if (isApiError(error) && error.code === 'MAIL_HOST_REJECTED') {
      const details = mailHostRejectedErrorDetailsSchema.safeParse(error.details);
      if (details.success) {
        const { server, reason } = details.data;
        const prefix = server === 'smtp' ? 'smtp' : 'imap';
        const field =
          reason === 'port_not_allowed'
            ? `${prefix}Port`
            : reason === 'insecure_connection'
              ? `${prefix}Security`
              : `${prefix}Host`;
        form.setError(field as keyof MailFormInput, {
          type: 'server',
          message: mailFailureText(reason),
        });
        return null;
      }
    }
    if (isApiError(error) && error.code === 'VALIDATION_FAILED' && error.issues.length > 0) {
      let placed = 0;
      for (const issue of error.issues) {
        const field = SERVER_FIELD[issue.path];
        if (!field) continue;
        form.setError(field, {
          type: 'server',
          message: field.endsWith('Password') ? mailText('passwordRequired') : mailText('required'),
        });
        placed += 1;
      }
      if (placed === error.issues.length) return null;
    }
    return applyApiError(form, error, []);
  };

  const runTest = () => {
    setNotice(null);
    test.mutate(undefined, {
      onSuccess: (result) => {
        if (result.ok) {
          toast({
            tone: 'positive',
            title: mailText('testOk'),
            description: mailText('testOkText'),
          });
        } else {
          setNotice(testNotice(result));
        }
      },
      onError: (error) => {
        setNotice(applyApiError(form, error, []));
      },
    });
  };

  const securityField = (server: 'smtp' | 'imap') => {
    const name = server === 'smtp' ? 'smtpSecurity' : 'imapSecurity';
    const portName = server === 'smtp' ? 'smtpPort' : 'imapPort';
    return (
      <FormField
        label={mailText('security')}
        error={errors[name]?.message}
        hint={
          (server === 'smtp' ? smtpSecurity : imapSecurity) === 'none'
            ? mailText('securityNoneHint')
            : undefined
        }
      >
        <Controller
          control={form.control}
          name={name}
          render={({ field }) => (
            <Select
              options={SECURITY_OPTIONS}
              value={field.value}
              onValueChange={(value) => {
                const mode = value as MailSecurity;
                field.onChange(mode);
                form.setValue(portName, defaultPort(server, mode), { shouldDirty: true });
              }}
            />
          )}
        />
      </FormField>
    );
  };

  const passwordHint = (stored: boolean) =>
    stored ? mailText('passwordStored') : mailText('passwordNew');

  return (
    <form
      noValidate
      aria-label={mailText('title')}
      className="m-0 flex flex-col gap-6"
      onSubmit={(event) => {
        void onSubmit(event);
      }}
    >
      <StatusBanner account={account} />
      <FormBanner notice={notice} />
      <FormSection
        variant="settings"
        title={mailText('senderTitle')}
        description={mailText('senderDescription')}
        columns="2"
      >
        <FormField label={mailText('fromName')} error={errors.fromName?.message} required>
          <Input autoComplete="organization" {...form.register('fromName')} />
        </FormField>
        <FormField label={mailText('fromEmail')} error={errors.fromEmail?.message} required>
          <Input type="email" autoComplete="email" {...form.register('fromEmail')} />
        </FormField>
        <Controller
          control={form.control}
          name="bccSelf"
          render={({ field }) => (
            <Switch
              className="col-span-full"
              layout="between"
              label={mailText('bccSelf')}
              description={mailText('bccSelfHint')}
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />
      </FormSection>

      <FormSection
        variant="settings"
        title={mailText('smtpTitle')}
        description={mailText('smtpDescription')}
        columns="2"
      >
        <FormField
          label={mailText('host')}
          hint={mailText('hostHint')}
          error={errors.smtpHost?.message}
          className="col-span-full"
          required
        >
          <Input spellCheck={false} autoComplete="off" {...form.register('smtpHost')} />
        </FormField>
        {securityField('smtp')}
        <FormField
          label={mailText('port')}
          hint={
            smtpSecurity === 'starttls' ? mailText('portHintStarttls') : mailText('portHintTls')
          }
          error={errors.smtpPort?.message}
          required
        >
          <Input type="text" inputMode="numeric" {...form.register('smtpPort')} />
        </FormField>
        <FormField label={mailText('username')} error={errors.smtpUsername?.message} required>
          <Input spellCheck={false} autoComplete="off" {...form.register('smtpUsername')} />
        </FormField>
        <FormField
          label={mailText('password')}
          hint={passwordHint(account?.hasSmtpSecret ?? false)}
          error={errors.smtpPassword?.message}
          required={!(account?.hasSmtpSecret ?? false)}
        >
          <Input type="password" autoComplete="new-password" {...form.register('smtpPassword')} />
        </FormField>
      </FormSection>

      <FormSection
        variant="settings"
        title={mailText('imapTitle')}
        description={mailText('imapDescription')}
        columns="2"
        footer={
          <>
            <FormSectionStatus state={isDirty ? 'dirty' : 'saved'}>
              {isDirty ? mailText('saveFirst') : ''}
            </FormSectionStatus>
            <Button
              variant="secondary"
              icon={PlugZap}
              loading={test.isPending}
              aria-disabled={account === null || isDirty ? true : undefined}
              onClick={() => {
                if (account !== null && !isDirty) runTest();
              }}
            >
              {mailText('test')}
            </Button>
            <Button type="submit" variant="primary" icon={CircleCheck} loading={save.isPending}>
              {mailText('save')}
            </Button>
          </>
        }
      >
        <Controller
          control={form.control}
          name="imapEnabled"
          render={({ field }) => (
            <Switch
              className="col-span-full"
              layout="between"
              label={mailText('imapEnabled')}
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />
        {imapEnabled ? (
          <>
            <FormField
              label={mailText('host')}
              hint={mailText('imapHostHint')}
              error={errors.imapHost?.message}
              className="col-span-full"
              required
            >
              <Input spellCheck={false} autoComplete="off" {...form.register('imapHost')} />
            </FormField>
            {securityField('imap')}
            <FormField label={mailText('port')} error={errors.imapPort?.message} required>
              <Input type="text" inputMode="numeric" {...form.register('imapPort')} />
            </FormField>
            <FormField label={mailText('username')} error={errors.imapUsername?.message} required>
              <Input spellCheck={false} autoComplete="off" {...form.register('imapUsername')} />
            </FormField>
            <FormField
              label={mailText('password')}
              hint={passwordHint(account?.hasImapSecret ?? false)}
              error={errors.imapPassword?.message}
              required={!(account?.hasImapSecret ?? false)}
            >
              <Input
                type="password"
                autoComplete="new-password"
                {...form.register('imapPassword')}
              />
            </FormField>
            <FormField
              label={mailText('sentFolder')}
              hint={mailText('sentFolderHint')}
              error={errors.imapSentFolder?.message}
              className="col-span-full"
              required
            >
              <Input spellCheck={false} autoComplete="off" {...form.register('imapSentFolder')} />
            </FormField>
          </>
        ) : null}
      </FormSection>
    </form>
  );
}
