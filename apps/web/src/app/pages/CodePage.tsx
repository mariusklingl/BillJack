import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { isApiError, useApi } from '../../api/index.ts';
import {
  applyApiError,
  codeFormSchema,
  FormBanner,
  formatWait,
  recoveryFormSchema,
  useApiForm,
  type ErrorNotice,
} from '../../forms/index.ts';
import { appText } from '../../i18n/app.ts';
import {
  AuthForm,
  Banner,
  Button,
  FormField,
  Input,
  authCodeClass,
  authSubmitClass,
} from '../../ui/index.ts';
import { AuthPage, useAuthSearch, useFinishSignIn, useLock } from '../flow.tsx';

/** Second step of the sign-in: the six-digit code of the app, or – the other page – a recovery code. */
export function CodePage() {
  const api = useApi();
  const search = useAuthSearch();
  const finish = useFinishSignIn();
  const form = useApiForm(codeFormSchema, { code: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { remaining, lock } = useLock();
  const locked = remaining > 0;
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await api.auth.submitCode(values.code);
      await finish(search.redirect);
    } catch (error) {
      if (isApiError(error) && error.code === 'RATE_LIMITED' && error.retryAfterSeconds) {
        lock(error.retryAfterSeconds);
        return;
      }
      form.resetField('code');
      setNotice(applyApiError(form, error, ['code']));
    }
  });

  return (
    <AuthPage
      title={appText('codeTitle')}
      lead={appText('codeLead')}
      alt={
        <>
          {appText('noAppAccess')}
          <br />
          <Button variant="link" asChild>
            <Link to="/sign-in/recovery" search={{ redirect: search.redirect }}>
              {appText('useRecoveryCode')}
            </Link>
          </Button>
        </>
      }
    >
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        {locked ? (
          <Banner
            tone="critical"
            variant="inline"
            title={appText('lockedTitle', { wait: formatWait(remaining) })}
          >
            {appText('lockedText')}
          </Banner>
        ) : (
          <FormBanner notice={notice} />
        )}
        <FormField
          label={appText('codeLabel')}
          hint={appText('codeHint')}
          error={errors.code?.message}
          disabled={locked}
        >
          <Input
            className={authCodeClass}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            {...form.register('code')}
          />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          shortcut={locked ? undefined : '↵'}
          className={authSubmitClass}
          loading={isSubmitting}
          disabled={locked}
        >
          {locked ? appText('lockedWait', { wait: formatWait(remaining) }) : appText('codeSubmit')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}

/** Sign-in with a recovery code: each works once. Codes are case-sensitive – sent as typed. */
export function RecoveryPage() {
  const api = useApi();
  const search = useAuthSearch();
  const finish = useFinishSignIn();
  const form = useApiForm(recoveryFormSchema, { code: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { remaining, lock } = useLock();
  const locked = remaining > 0;
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await api.auth.submitRecoveryCode(values.code);
      await finish(search.redirect);
    } catch (error) {
      if (isApiError(error) && error.code === 'RATE_LIMITED' && error.retryAfterSeconds) {
        lock(error.retryAfterSeconds);
        return;
      }
      form.resetField('code');
      setNotice(applyApiError(form, error, ['code']));
    }
  });

  return (
    <AuthPage
      title={appText('recoveryTitle')}
      lead={appText('recoveryLead')}
      alt={
        <Button variant="link" asChild>
          <Link to="/sign-in/code" search={{ redirect: search.redirect }}>
            {appText('useAppCode')}
          </Link>
        </Button>
      }
    >
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        {locked ? (
          <Banner
            tone="critical"
            variant="inline"
            title={appText('lockedTitle', { wait: formatWait(remaining) })}
          >
            {appText('lockedText')}
          </Banner>
        ) : (
          <FormBanner notice={notice} />
        )}
        <FormField label={appText('recoveryLabel')} error={errors.code?.message} disabled={locked}>
          <Input
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            {...form.register('code')}
          />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          shortcut={locked ? undefined : '↵'}
          className={authSubmitClass}
          loading={isSubmitting}
          disabled={locked}
        >
          {locked
            ? appText('lockedWait', { wait: formatWait(remaining) })
            : appText('recoverySubmit')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}
