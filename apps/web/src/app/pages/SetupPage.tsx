import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '../../api/index.ts';
import {
  applyApiError,
  FormBanner,
  setupFormSchema,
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
  Skeleton,
  authSubmitClass,
} from '../../ui/index.ts';
import { authMemory } from '../auth-memory.ts';
import { AuthPage } from '../flow.tsx';
import { beginTwoFactorSetup } from '../two-factor-flow.ts';

/** First start: the first account and workspace. Only while the API says `setupRequired`. */
export function SetupPage() {
  const api = useApi();
  const navigate = useNavigate();
  const status = useQuery({
    queryKey: ['setup-status'],
    queryFn: () => api.setup.status(),
    staleTime: 0,
  });
  const form = useApiForm(setupFormSchema, {
    name: '',
    email: '',
    workspaceName: '',
    password: '',
    repeat: '',
    setupToken: '',
  });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      const { setupToken, repeat: _repeat, ...body } = values;
      await api.setup.run(body, setupToken);
      authMemory.rememberEmail(body.email);
      await beginTwoFactorSetup(api, body.password);
      await navigate({ to: '/two-factor' });
    } catch (error) {
      form.resetField('password');
      form.resetField('repeat');
      setNotice(applyApiError(form, error, ['name', 'email', 'workspaceName', 'password']));
    }
  });

  if (status.isPending) {
    return (
      <AuthPage title={appText('setupTitle')}>
        <Skeleton shape="line" />
        <Skeleton shape="line" />
      </AuthPage>
    );
  }
  if (status.isError) {
    return (
      <AuthPage title={appText('setupTitle')}>
        <Banner
          tone="critical"
          variant="inline"
          title={appText('loadFailedTitle')}
          action={
            <Button size="sm" variant="secondary" onClick={() => void status.refetch()}>
              {appText('retry')}
            </Button>
          }
        >
          {appText('loadFailedText')}
        </Banner>
      </AuthPage>
    );
  }
  if (!status.data.setupRequired) {
    return (
      <AuthPage title={appText('setupDoneTitle')} lead={appText('setupDoneText')}>
        <Button variant="primary" className={authSubmitClass} asChild>
          <Link to="/sign-in">{appText('signInSubmit')}</Link>
        </Button>
      </AuthPage>
    );
  }
  return (
    <AuthPage title={appText('setupTitle')} lead={appText('setupLead')}>
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        <FormBanner notice={notice} />
        <FormField
          label={appText('setupToken')}
          hint={appText('setupTokenHint')}
          error={errors.setupToken?.message}
        >
          <Input type="password" autoComplete="off" {...form.register('setupToken')} />
        </FormField>
        <FormField label={appText('setupName')} error={errors.name?.message}>
          <Input autoComplete="name" {...form.register('name')} />
        </FormField>
        <FormField label={appText('email')} error={errors.email?.message}>
          <Input type="email" autoComplete="username" {...form.register('email')} />
        </FormField>
        <FormField label={appText('setupWorkspace')} error={errors.workspaceName?.message}>
          <Input autoComplete="organization" {...form.register('workspaceName')} />
        </FormField>
        <FormField label={appText('password')} error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" {...form.register('password')} />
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
          {appText('setupSubmit')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}
