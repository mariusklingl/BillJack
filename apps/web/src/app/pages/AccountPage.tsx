import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { isApiError, useApi } from '../../api/index.ts';
import {
  apiErrorNotice,
  applyApiError,
  changePasswordFormSchema,
  FormBanner,
  renewCodesFormSchema,
  useApiForm,
  type ErrorNotice,
} from '../../forms/index.ts';
import { appText } from '../../i18n/app.ts';
import {
  Badge,
  Banner,
  Button,
  Card,
  CodeActions,
  CodeBox,
  CodeGrid,
  CodeHint,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
  KeyValueList,
  PageHeader,
  Skeleton,
  toast,
} from '../../ui/index.ts';
import { deviceLabel } from '../device-label.ts';
import { useDocumentTitle } from '../flow.tsx';
import { useSession } from '../session.ts';
import { useSessionActions } from '../session-actions.ts';

const ROLE_NAME = {
  owner: 'roleNameOwner',
  member: 'roleNameMember',
  readonly: 'roleNameReadonly',
} as const;

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

/** Profil und Sicherheit (SCR-75). The server checks every action; "fresh confirmation" is asked for by the dialog. */
export function AccountPage() {
  useDocumentTitle(appText('accountTitle'));
  const session = useSession();
  if (!session) return null;
  const role = session.activeWorkspace?.role;
  return (
    <div className="flex max-w-content-text flex-col gap-6">
      <PageHeader
        title={appText('accountTitle')}
        subtitle={<span className="text-body text-muted">{appText('accountLead')}</span>}
      />
      <Card title={appText('accountProfile')}>
        <Card.Section>
          <KeyValueList
            aria-label={appText('accountProfile')}
            items={[
              { label: appText('accountName'), value: session.user.name },
              { label: appText('accountEmail'), value: session.user.email },
              { label: appText('accountWorkspace'), value: session.activeWorkspace?.name },
              { label: appText('accountRole'), value: role ? appText(ROLE_NAME[role]) : null },
            ]}
          />
        </Card.Section>
      </Card>
      <PasswordCard />
      <RecoveryCodesCard />
      <DevicesCard />
    </div>
  );
}

function PasswordCard() {
  const api = useApi();
  const form = useApiForm(changePasswordFormSchema, {
    currentPassword: '',
    newPassword: '',
    repeat: '',
  });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await api.session.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      form.reset();
      toast({ tone: 'positive', title: appText('passwordChanged') });
    } catch (error) {
      form.resetField('currentPassword');
      setNotice(applyApiError(form, error, ['currentPassword', 'newPassword']));
    }
  });
  return (
    <Card title={appText('accountPassword')}>
      <Card.Section>
        <p className="m-0 text-muted">{appText('accountPasswordLead')}</p>
        <form
          noValidate
          className="m-0 flex max-w-dialog-sm flex-col gap-4"
          onSubmit={(event) => {
            void onSubmit(event);
          }}
        >
          <FormBanner notice={notice} />
          <FormField label={appText('currentPassword')} error={errors.currentPassword?.message}>
            <Input
              type="password"
              autoComplete="current-password"
              {...form.register('currentPassword')}
            />
          </FormField>
          <FormField label={appText('newPassword')} error={errors.newPassword?.message}>
            <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
          </FormField>
          <FormField label={appText('repeatPassword')} error={errors.repeat?.message}>
            <Input type="password" autoComplete="new-password" {...form.register('repeat')} />
          </FormField>
          <div>
            <Button type="submit" variant="primary" loading={isSubmitting}>
              {appText('passwordSave')}
            </Button>
          </div>
        </form>
      </Card.Section>
    </Card>
  );
}

function RecoveryCodesCard() {
  const api = useApi();
  const form = useApiForm(renewCodesFormSchema, { password: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      const answer = await api.session.renewRecoveryCodes(values.password);
      setCodes(answer.recoveryCodes);
      form.reset();
      toast({ tone: 'positive', title: appText('accountCodesRenewed') });
    } catch (error) {
      form.resetField('password');
      setNotice(applyApiError(form, error, ['password']));
    }
  });
  const text = codes?.join('\n') ?? '';
  return (
    <Card title={appText('accountCodes')}>
      <Card.Section>
        <p className="m-0 text-muted">{appText('accountCodesLead')}</p>
        {codes ? (
          <CodeBox
            title={appText('codesBoxTitle')}
            meta={appText('codesMeta', { count: codes.length })}
          >
            <CodeGrid label={appText('codesBoxTitle')} codes={codes.map((value) => ({ value }))} />
            <CodeHint>{appText('codesHint')}</CodeHint>
            <CodeActions
              copyText={text}
              copyLabel={appText('codesCopyAll')}
              onCopyFailed={() => {
                toast({ tone: 'critical', title: appText('codesCopyFailed') });
              }}
              downloadText={text}
              downloadName={appText('codesDownloadName')}
              downloadLabel={appText('codesDownload')}
            />
            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCodes(null);
                }}
              >
                {appText('codesHide')}
              </Button>
            </div>
          </CodeBox>
        ) : (
          <form
            noValidate
            className="m-0 flex max-w-dialog-sm flex-col gap-4"
            onSubmit={(event) => {
              void onSubmit(event);
            }}
          >
            <FormBanner notice={notice} />
            <FormField label={appText('accountCodesPassword')} error={errors.password?.message}>
              <Input
                type="password"
                autoComplete="current-password"
                {...form.register('password')}
              />
            </FormField>
            <div>
              <Button type="submit" variant="secondary" loading={isSubmitting}>
                {appText('accountCodesRenew')}
              </Button>
            </div>
          </form>
        )}
      </Card.Section>
    </Card>
  );
}

function DevicesCard() {
  const api = useApi();
  const queryClient = useQueryClient();
  const actions = useSessionActions();
  const devices = useQuery({
    queryKey: ['devices'],
    queryFn: () => api.session.devices(),
    staleTime: 0,
  });
  const [confirmAll, setConfirmAll] = useState(false);
  const end = useMutation({
    mutationFn: (id: string) => api.session.endDevice(id),
    onSuccess: async () => {
      toast({ tone: 'positive', title: appText('deviceEnded') });
      await queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (error) => {
      toast({
        tone: 'critical',
        title: appText('deviceEndFailed'),
        description: apiErrorNotice(error).title,
      });
    },
  });
  const everywhere = useMutation({
    mutationFn: () => api.session.signOutEverywhere(),
    onSuccess: async () => {
      setConfirmAll(false);
      await actions.leave();
    },
    onError: (error) => {
      setConfirmAll(false);
      if (!isApiError(error) || error.code !== 'UNAUTHENTICATED') {
        toast({
          tone: 'critical',
          title: appText('signOutFailed'),
          description: apiErrorNotice(error).title,
        });
      }
    },
  });
  return (
    <Card
      title={appText('accountDevices')}
      footer={
        <Button
          variant="critical"
          onClick={() => {
            setConfirmAll(true);
          }}
        >
          {appText('signOutEverywhere')}
        </Button>
      }
    >
      <Card.Section>
        <p className="m-0 text-muted">{appText('accountDevicesLead')}</p>
        {devices.isPending ? (
          <Skeleton shape="line" />
        ) : devices.isError ? (
          <Banner
            tone="critical"
            variant="inline"
            title={appText('loadFailedTitle')}
            action={
              <Button size="sm" variant="secondary" onClick={() => void devices.refetch()}>
                {appText('retry')}
              </Button>
            }
          >
            {appText('loadFailedText')}
          </Banner>
        ) : (
          <ul
            aria-label={appText('accountDevices')}
            className="m-0 flex list-none flex-col gap-2 p-0"
          >
            {devices.data.items.map((device) => (
              <li
                key={device.id}
                className="flex flex-wrap items-center gap-3 rounded-control border-hairline border-line px-3 py-2"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">
                    {deviceLabel(device.userAgent, appText('deviceUnknown'))}
                    {device.current ? (
                      <>
                        {' '}
                        <Badge variant="outline">{appText('deviceCurrent')}</Badge>
                      </>
                    ) : null}
                  </span>
                  <span className="text-meta text-muted">
                    {appText('deviceLastSeen', { when: when.format(new Date(device.lastSeenAt)) })}
                  </span>
                </div>
                {device.current ? null : (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={end.isPending && end.variables === device.id}
                    onClick={() => {
                      end.mutate(device.id);
                    }}
                  >
                    {appText('deviceEnd')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card.Section>
      <Dialog open={confirmAll} onOpenChange={setConfirmAll}>
        <DialogContent
          title={appText('signOutEverywhereTitle')}
          description={appText('signOutEverywhereText')}
          tone="critical"
          busy={everywhere.isPending}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={appText('cancel')}
              confirm={{
                label: appText('signOutEverywhere'),
                loading: everywhere.isPending,
                onClick: () => {
                  everywhere.mutate();
                },
              }}
            />
          }
        />
      </Dialog>
    </Card>
  );
}
