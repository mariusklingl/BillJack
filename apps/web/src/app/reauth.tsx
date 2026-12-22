// "Confirm that it is you": the API answers 401 REAUTHENTICATION_REQUIRED for sensitive actions.
// The transport asks this module; one dialog opens (even if several calls ask at once), the person
// enters password and code, `session/reauth` is called, and the transport repeats the original
// call exactly once. Cancel → the original call fails as it did.
import { useSyncExternalStore } from 'react';
import { useState } from 'react';
import { useApi } from '../api/index.ts';
import {
  applyApiError,
  FormBanner,
  reauthFormSchema,
  useApiForm,
  type ErrorNotice,
} from '../forms/index.ts';
import { appText } from '../i18n/app.ts';
import {
  authCodeClass,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
} from '../ui/index.ts';

type Pending = { readonly promise: Promise<boolean>; readonly settle: (ok: boolean) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  listeners.forEach((listener) => {
    listener();
  });
};

/** Hook for the transport. Coalesced: all callers wait for the same dialog. */
export function requestReauthentication(): Promise<boolean> {
  if (pending) return pending.promise;
  let settle: (ok: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  pending = { promise, settle };
  emit();
  return promise;
}

function finish(ok: boolean): void {
  const current = pending;
  pending = null;
  current?.settle(ok);
  emit();
}

function useOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => pending !== null,
  );
}

export function ReauthDialog() {
  const open = useOpen();
  if (!open) return null;
  return <ReauthForm />;
}

function ReauthForm() {
  const api = useApi();
  const form = useApiForm(reauthFormSchema, { password: '', code: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await api.session.reauth(values);
      finish(true);
    } catch (error) {
      form.resetField('code');
      setNotice(applyApiError(form, error, ['password', 'code']));
    }
  });
  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(next) => {
        if (!next) finish(false);
      }}
    >
      <DialogContent
        title={appText('reauthTitle')}
        description={appText('reauthLead')}
        size="sm"
        busy={isSubmitting}
        footer={
          <DialogFooter
            note={appText('reauthNote')}
            confirm={{
              label: appText('reauthSubmit'),
              type: 'submit',
              form: 'reauth-form',
              loading: isSubmitting,
              shortcut: '⌘↵',
            }}
          />
        }
      >
        <form
          id="reauth-form"
          noValidate
          className="m-0 flex flex-col gap-4"
          onSubmit={(event) => {
            void onSubmit(event);
          }}
        >
          <FormBanner notice={notice} />
          <FormField label={appText('password')} error={errors.password?.message}>
            <Input type="password" autoComplete="current-password" {...form.register('password')} />
          </FormField>
          <FormField label={appText('codeLabel')} error={errors.code?.message}>
            <Input
              className={authCodeClass}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              {...form.register('code')}
            />
          </FormField>
        </form>
      </DialogContent>
    </Dialog>
  );
}
