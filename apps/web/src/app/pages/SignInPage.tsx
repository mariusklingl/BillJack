import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi, isApiError } from '../../api/index.ts';
import {
  applyApiError,
  FormBanner,
  formatWait,
  signInFormSchema,
  useApiForm,
  type ErrorNotice,
} from '../../forms/index.ts';
import { appText } from '../../i18n/app.ts';
import { AuthForm, Banner, Button, FormField, Input, authSubmitClass } from '../../ui/index.ts';
import { authMemory } from '../auth-memory.ts';
import { AuthPage, useAuthSearch, useFinishSignIn, useLock } from '../flow.tsx';
import { beginTwoFactorSetup } from '../two-factor-flow.ts';

export function SignInPage() {
  const api = useApi();
  const navigate = useNavigate();
  const search = useAuthSearch();
  const finish = useFinishSignIn();
  const form = useApiForm(signInFormSchema, { email: authMemory.email() ?? '', password: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { remaining, lock } = useLock();
  const locked = remaining > 0;
  const expired = search.reason === 'expired';
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      const answer = await api.auth.signIn(values);
      authMemory.rememberEmail(values.email);
      if (answer.next === 'done') return await finish(search.redirect);
      if (answer.next === 'two_factor_setup') {
        await beginTwoFactorSetup(api, values.password);
        return await navigate({ to: '/two-factor', search: { redirect: search.redirect } });
      }
      return await navigate({ to: '/sign-in/code', search: { redirect: search.redirect } });
    } catch (error) {
      if (isApiError(error) && error.code === 'RATE_LIMITED' && error.retryAfterSeconds) {
        lock(error.retryAfterSeconds);
        return;
      }
      form.resetField('password');
      setNotice(applyApiError(form, error, ['email', 'password']));
    }
  });

  return (
    <AuthPage
      title={appText('signInTitle')}
      lead={expired ? appText('signInLeadExpired') : undefined}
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
        <FormField label={appText('email')} error={errors.email?.message} disabled={locked}>
          <Input type="email" autoComplete="username" {...form.register('email')} />
        </FormField>
        <FormField
          label={appText('password')}
          error={errors.password?.message}
          disabled={locked}
          aside={
            <Button variant="link" asChild>
              <Link to="/forgot-password">{appText('forgotPassword')}</Link>
            </Button>
          }
        >
          <Input type="password" autoComplete="current-password" {...form.register('password')} />
        </FormField>
        <Button
          type="submit"
          className={authSubmitClass}
          loading={isSubmitting}
          disabled={locked}
          variant="primary"
          shortcut={locked ? undefined : '↵'}
        >
          {locked
            ? appText('lockedWait', { wait: formatWait(remaining) })
            : appText('signInSubmit')}
        </Button>
      </AuthForm>
      <p className="text-meta m-0 border-t-hairline border-line pt-4 text-muted">
        {appText('signInNext')}
      </p>
    </AuthPage>
  );
}
