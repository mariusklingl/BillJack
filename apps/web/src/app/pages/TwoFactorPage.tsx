import { useState } from 'react';
import { useApi } from '../../api/index.ts';
import {
  applyApiError,
  codeFormSchema,
  FormBanner,
  twoFactorPasswordFormSchema,
  useApiForm,
  type ErrorNotice,
} from '../../forms/index.ts';
import { appText } from '../../i18n/app.ts';
import {
  AuthForm,
  Banner,
  Button,
  Checkbox,
  CodeActions,
  CodeBox,
  CodeGrid,
  CodeHint,
  CodeKey,
  CodeQr,
  FormField,
  Input,
  authCodeClass,
  authSubmitClass,
  toast,
} from '../../ui/index.ts';
import { authMemory } from '../auth-memory.ts';
import { AuthPage, useAuthSearch, useFinishSignIn } from '../flow.tsx';
import { beginTwoFactorSetup } from '../two-factor-flow.ts';

/** The key (secret) of an otpauth URI, for typing by hand. */
function keyOf(uri: string): string {
  try {
    return new URL(uri).searchParams.get('secret') ?? '';
  } catch {
    return '';
  }
}

/** Account name shown below the QR code (without the secret). */
function accountOf(uri: string): string {
  try {
    return decodeURIComponent(new URL(uri).pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}

/**
 * Set up the second factor: scan the QR code, confirm with a code, then see the recovery codes once.
 * Everything secret stays in memory (auth-memory.ts); nothing is stored in the browser.
 */
export function TwoFactorPage() {
  const search = useAuthSearch();
  const [uri, setUri] = useState(() => authMemory.totpUri());
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  if (codes) return <CodesStep codes={codes} redirect={search.redirect} />;
  if (!uri)
    return (
      <PasswordStep
        onStarted={() => {
          setUri(authMemory.totpUri());
        }}
      />
    );
  return (
    <ScanStep
      uri={uri}
      onConfirmed={() => {
        setCodes(authMemory.recoveryCodes() ?? []);
        authMemory.dropSetup();
      }}
    />
  );
}

/** Only when the page is opened without the password at hand: ask once more. */
function PasswordStep({ onStarted }: { onStarted: () => void }) {
  const api = useApi();
  const form = useApiForm(twoFactorPasswordFormSchema, { password: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await beginTwoFactorSetup(api, values.password);
      onStarted();
    } catch (error) {
      form.resetField('password');
      setNotice(applyApiError(form, error, ['password']));
    }
  });
  return (
    <AuthPage title={appText('twoFactorTitle')} lead={appText('twoFactorPasswordLead')}>
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        <FormBanner notice={notice} />
        <FormField label={appText('password')} error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...form.register('password')} />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          shortcut="↵"
          className={authSubmitClass}
          loading={isSubmitting}
        >
          {appText('twoFactorStart')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}

function ScanStep({ uri, onConfirmed }: { uri: string; onConfirmed: () => void }) {
  const api = useApi();
  const form = useApiForm(codeFormSchema, { code: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { errors, isSubmitting } = form.formState;
  const secret = keyOf(uri);
  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await api.auth.confirmTwoFactor(values.code);
      onConfirmed();
    } catch (error) {
      form.resetField('code');
      setNotice(applyApiError(form, error, ['code']));
    }
  });
  return (
    <AuthPage title={appText('twoFactorTitle')} lead={appText('twoFactorLead')}>
      <CodeBox title={appText('twoFactorScan')} headingLevel={2}>
        <CodeQr value={uri} label={appText('twoFactorQrLabel')}>
          <CodeHint>{appText('twoFactorManual')}</CodeHint>
          <CodeKey label={appText('twoFactorKeyLabel')} value={secret} />
          <CodeActions
            copyText={secret}
            copyLabel={appText('twoFactorKeyCopy')}
            onCopyFailed={() => {
              toast({ tone: 'critical', title: appText('codesCopyFailed') });
            }}
          />
          <CodeHint>{accountOf(uri)}</CodeHint>
        </CodeQr>
      </CodeBox>
      <AuthForm
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        noValidate
      >
        <FormBanner notice={notice} />
        <FormField
          label={appText('twoFactorConfirmLabel')}
          hint={appText('codeHint')}
          error={errors.code?.message}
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
          shortcut="↵"
          className={authSubmitClass}
          loading={isSubmitting}
        >
          {appText('twoFactorConfirm')}
        </Button>
      </AuthForm>
    </AuthPage>
  );
}

function CodesStep({ codes, redirect }: { codes: readonly string[]; redirect: unknown }) {
  const finish = useFinishSignIn();
  const [saved, setSaved] = useState(false);
  const text = codes.join('\n');
  return (
    <AuthPage title={appText('codesTitle')} lead={appText('codesLead')}>
      {codes.length === 0 ? (
        <Banner tone="warning" variant="inline" title={appText('codesLost')} />
      ) : (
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
        </CodeBox>
      )}
      <Checkbox label={appText('codesSaved')} checked={saved} onCheckedChange={setSaved} />
      <Button
        variant="primary"
        className={authSubmitClass}
        disabled={codes.length > 0 && !saved}
        onClick={() => {
          void finish(redirect);
        }}
      >
        {appText('codesContinue')}
      </Button>
    </AuthPage>
  );
}
