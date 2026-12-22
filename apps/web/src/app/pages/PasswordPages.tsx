import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { isApiError, useApi } from '../../api/index.ts';
import {
  applyApiError,
  forgotFormSchema,
  FormBanner,
  resetFormSchema,
  useApiForm,
  type ErrorNotice,
} from '../../forms/index.ts';
import { appText } from '../../i18n/app.ts';
import { AuthForm, Button, FormField, Input, authSubmitClass } from '../../ui/index.ts';
import { AuthPage } from '../flow.tsx';
import { forgetFragmentToken, takeFragmentToken } from '../fragment-token.ts';

const backToSignIn = (
  <Button variant="link" asChild>
    <Link to="/sign-in">{appText('backToSignIn')}</Link>
  </Button>
);

/** Ask for a reset link. The answer is the same whether the account exists or not. */
export function ForgotPasswordPage() {
  const api = useApi();
  const form = useApiForm(forgotFormSchema, { email: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [sent, setSent] = useState(false);
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await api.auth.forgotPassword(values.email);
      setSent(true);
    } catch (error) {
      setNotice(applyApiError(form, error, ['email']));
    }
  });
  if (sent) {
    return (
      <AuthPage
        title={appText('forgotSentTitle')}
        lead={appText('forgotSentLead')}
        alt={backToSignIn}
      />
    );
  }
  return (
    <AuthPage title={appText('forgotTitle')} lead={appText('forgotLead')} alt={backToSignIn}>
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        <FormBanner notice={notice} />
        <FormField label={appText('email')} error={errors.email?.message}>
          <Input type="email" autoComplete="username" {...form.register('email')} />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          shortcut="↵"
          className={authSubmitClass}
          loading={isSubmitting}
        >
          {appText('forgotSubmit')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}

/** Set a new password with the token of the e-mail link (`/reset-password#token=…`). */
export function ResetPasswordPage() {
  const api = useApi();
  const [token] = useState(() => takeFragmentToken('reset-password'));
  const form = useApiForm(resetFormSchema, { newPassword: '', repeat: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [state, setState] = useState<'form' | 'done' | 'invalid'>(token ? 'form' : 'invalid');
  const { errors, isSubmitting } = form.formState;
  useEffect(
    () => () => {
      if (state !== 'form') forgetFragmentToken();
    },
    [state],
  );

  const onSubmit = form.handleSubmit(async (values) => {
    if (!token) return;
    setNotice(null);
    try {
      await api.auth.resetPassword(token, values.newPassword);
      forgetFragmentToken();
      setState('done');
    } catch (error) {
      if (isApiError(error) && error.code === 'RESET_TOKEN_INVALID') {
        forgetFragmentToken();
        setState('invalid');
        return;
      }
      setNotice(applyApiError(form, error, ['newPassword']));
    }
  });

  if (state === 'invalid') {
    return (
      <AuthPage
        title={appText('resetInvalidTitle')}
        lead={appText('resetInvalidLead')}
        alt={backToSignIn}
      >
        <Button variant="primary" className={authSubmitClass} asChild>
          <Link to="/forgot-password">{appText('resetNewLink')}</Link>
        </Button>
      </AuthPage>
    );
  }
  if (state === 'done') {
    return (
      <AuthPage title={appText('resetDoneTitle')} lead={appText('resetDoneLead')}>
        <Button variant="primary" className={authSubmitClass} asChild>
          <Link to="/sign-in">{appText('signInSubmit')}</Link>
        </Button>
      </AuthPage>
    );
  }
  return (
    <AuthPage title={appText('resetTitle')} lead={appText('resetLead')}>
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        <FormBanner notice={notice} />
        <FormField label={appText('newPassword')} error={errors.newPassword?.message}>
          <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
        </FormField>
        <FormField label={appText('repeatPassword')} error={errors.repeat?.message}>
          <Input type="password" autoComplete="new-password" {...form.register('repeat')} />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          shortcut="↵"
          className={authSubmitClass}
          loading={isSubmitting}
        >
          {appText('resetSubmit')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}
