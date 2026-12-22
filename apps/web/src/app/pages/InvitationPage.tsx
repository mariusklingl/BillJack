import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { isApiError, sessionQuery, SESSION_KEY, useApi } from '../../api/index.ts';
import {
  applyApiError,
  FormBanner,
  invitationFormSchema,
  useApiForm,
  type ErrorNotice,
} from '../../forms/index.ts';
import { appText } from '../../i18n/app.ts';
import {
  AuthForm,
  AuthInvite,
  Banner,
  Button,
  FormField,
  Input,
  Skeleton,
  authSubmitClass,
} from '../../ui/index.ts';
import { authMemory } from '../auth-memory.ts';
import { AuthPage } from '../flow.tsx';
import { forgetFragmentToken, takeBareFragmentToken } from '../fragment-token.ts';
import { beginTwoFactorSetup } from '../two-factor-flow.ts';

const ROLE_TEXT = {
  owner: 'roleOwner',
  member: 'roleMember',
  readonly: 'roleReadonly',
} as const;

function Invalid() {
  return (
    <AuthPage title={appText('inviteInvalidTitle')} lead={appText('inviteInvalidLead')}>
      <Button variant="primary" className={authSubmitClass} asChild>
        <Link to="/sign-in">{appText('backToSignIn')}</Link>
      </Button>
    </AuthPage>
  );
}

/** Accept an invitation (`/invitation#<token>`): a new account, or join with an existing one. */
export function InvitationPage() {
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [token] = useState(() => takeBareFragmentToken('invitation'));
  const preview = useQuery({
    queryKey: ['invitation-preview'],
    queryFn: () => api.invitations.preview(token ?? ''),
    enabled: token !== null,
    staleTime: 0,
    gcTime: 0,
  });
  const session = useQuery(sessionQuery(api));
  const form = useApiForm(invitationFormSchema, { name: '', password: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [joining, setJoining] = useState(false);
  const { errors, isSubmitting } = form.formState;
  useEffect(
    () => () => {
      queryClient.removeQueries({ queryKey: ['invitation-preview'] });
    },
    [queryClient],
  );

  if (token === null) return <Invalid />;
  if (preview.isError) {
    if (isApiError(preview.error) && preview.error.status < 500 && preview.error.status !== 0) {
      return <Invalid />;
    }
    return (
      <AuthPage title={appText('inviteTitle')}>
        <Banner
          tone="critical"
          variant="inline"
          title={appText('loadFailedTitle')}
          action={
            <Button size="sm" variant="secondary" onClick={() => void preview.refetch()}>
              {appText('retry')}
            </Button>
          }
        >
          {appText('loadFailedText')}
        </Banner>
      </AuthPage>
    );
  }
  if (preview.isPending || session.isPending) {
    return (
      <AuthPage title={appText('inviteTitle')}>
        <Skeleton shape="line" />
        <Skeleton shape="line" />
      </AuthPage>
    );
  }
  const invite = preview.data;
  const box = (
    <AuthInvite>
      <strong>{invite.workspaceName}</strong>
      <span className="text-muted">{appText(ROLE_TEXT[invite.role])}</span>
    </AuthInvite>
  );
  const lead = appText('inviteLead', { workspace: invite.workspaceName });
  const signedIn = session.data;

  if (invite.accountExists) {
    if (!signedIn) {
      return (
        <AuthPage
          title={appText('inviteTitle')}
          lead={appText('inviteExistingLead', { email: invite.email })}
        >
          {box}
          <Button variant="primary" className={authSubmitClass} asChild>
            <Link to="/sign-in" search={{ redirect: '/invitation' }}>
              {appText('inviteSignIn')}
            </Link>
          </Button>
        </AuthPage>
      );
    }
    if (signedIn.user.email.toLowerCase() !== invite.email.toLowerCase()) {
      return (
        <AuthPage title={appText('inviteTitle')} lead={lead}>
          {box}
          <Banner
            tone="warning"
            variant="inline"
            title={appText('inviteLoggedInOther', { email: signedIn.user.email })}
          />
        </AuthPage>
      );
    }
    return (
      <AuthPage title={appText('inviteTitle')} lead={lead}>
        {box}
        <FormBanner notice={notice} />
        <Button
          variant="primary"
          className={authSubmitClass}
          loading={joining}
          onClick={() => {
            setJoining(true);
            setNotice(null);
            void api.invitations
              .join(token)
              .then(async (next) => {
                forgetFragmentToken();
                queryClient.setQueryData(SESSION_KEY, next);
                await navigate({ to: '/' });
              })
              .catch((error: unknown) => {
                setNotice(applyApiError(form, error, []));
                setJoining(false);
              });
          }}
        >
          {appText('inviteJoin')}
        </Button>
      </AuthPage>
    );
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await api.invitations.accept(token, values);
      forgetFragmentToken();
      authMemory.rememberEmail(invite.email);
      await beginTwoFactorSetup(api, values.password);
      await navigate({ to: '/two-factor' });
    } catch (error) {
      form.resetField('password');
      setNotice(applyApiError(form, error, ['name', 'password']));
    }
  });
  return (
    <AuthPage title={appText('inviteTitle')} lead={lead}>
      {box}
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        <FormBanner notice={notice} />
        <FormField label={appText('email')} hint={appText('inviteEmailFixed')}>
          <Input type="email" value={invite.email} readOnly autoComplete="username" />
        </FormField>
        <FormField label={appText('inviteName')} error={errors.name?.message}>
          <Input autoComplete="name" {...form.register('name')} />
        </FormField>
        <FormField label={appText('password')} error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" {...form.register('password')} />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          shortcut="↵"
          className={authSubmitClass}
          loading={isSubmitting}
        >
          {appText('inviteAccept')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}
