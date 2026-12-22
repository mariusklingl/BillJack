// MAIL-02 / R-RE-10: a document leaves only through this dialog. It shows sender, recipients from
// the contact, subject and text from the template with the placeholders filled in, and the name
// of the stored PDF that will be attached. "Senden" queues the mail; the log shows how it went.
import type { MailCompose, MailComposeBlocker, MailEntity, MailMessage } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import { applyApiError, FormBanner, useApiForm, type ErrorNotice } from '../../forms/index.ts';
import {
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
  KeyValueList,
  Skeleton,
  SkeletonStatus,
  toast,
} from '../../ui/index.ts';
import { composeOptions, useSendDocument } from './api.ts';
import { deliveryText } from './delivery.messages.ts';
import { fileSize } from './file-size.ts';
import {
  SEND_FIELDS,
  sendFormDefaults,
  sendFormSchema,
  sendRequest,
  type SendFormInput,
} from './send-form.ts';

export type SendDocumentDialogProps = {
  /** The document to send; only invoices (and corrections) for now. */
  entity: MailEntity;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The mail is queued (status `queued`); the log shows when it is out. */
  onSent?: (message: MailMessage) => void;
};

const FORM_ID = 'send-document-form';

const BLOCKER_TEXT = {
  no_account: 'blockedNoAccount',
  account_not_verified: 'blockedNotVerified',
  not_finalized: 'blockedNotFinalized',
} as const satisfies Record<MailComposeBlocker, string>;

export function SendDocumentDialog({
  entity,
  open,
  onOpenChange,
  onSent,
}: SendDocumentDialogProps) {
  const client = useApiClient();
  const compose = useQuery({ ...composeOptions(client, entity), enabled: open });
  const [busy, setBusy] = useState(false);
  return (
    <Dialog variant="form" open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent
          title={deliveryText('dialogTitle')}
          description={deliveryText('dialogDescription')}
          busy={busy}
          footer={
            compose.data && compose.data.blockers.length === 0 ? (
              <DialogFooter
                confirm={{
                  label: deliveryText('send'),
                  type: 'submit',
                  form: FORM_ID,
                  shortcut: '⌘↵',
                  loading: busy,
                }}
              />
            ) : undefined
          }
        >
          {compose.isPending ? (
            <div aria-busy="true" className="flex flex-col gap-3">
              <SkeletonStatus>{deliveryText('loading')}</SkeletonStatus>
              <Skeleton shape="title" width="60%" />
              <Skeleton shape="block" />
            </div>
          ) : compose.isError ? (
            <Banner
              tone="critical"
              title={deliveryText('loadFailed')}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void compose.refetch();
                  }}
                >
                  {deliveryText('retry')}
                </Button>
              }
            >
              {deliveryText('loadFailedText')}
            </Banner>
          ) : compose.data.blockers.length > 0 ? (
            <Blocked blockers={compose.data.blockers} onLeave={() => onOpenChange(false)} />
          ) : (
            <SendForm
              entity={entity}
              compose={compose.data}
              onBusy={setBusy}
              onSent={(message) => {
                toast({
                  tone: 'positive',
                  title: deliveryText('queued'),
                  description: deliveryText('queuedText'),
                });
                onSent?.(message);
                onOpenChange(false);
              }}
            />
          )}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function Blocked({
  blockers,
  onLeave,
}: {
  blockers: readonly MailComposeBlocker[];
  onLeave: () => void;
}) {
  const canManage = useCan('manage');
  const navigate = useNavigate();
  const mailbox = blockers.some((blocker) => blocker !== 'not_finalized');
  return (
    <Banner
      variant="inline"
      tone="warning"
      title={deliveryText(BLOCKER_TEXT[blockers[0] ?? 'no_account'])}
      action={
        mailbox && canManage ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onLeave();
              void navigate({ to: '/settings/mail' });
            }}
          >
            {deliveryText('blockedSetUp')}
          </Button>
        ) : undefined
      }
    >
      {mailbox && !canManage ? deliveryText('blockedAskOwner') : undefined}
    </Banner>
  );
}

function SendForm({
  entity,
  compose,
  onBusy,
  onSent,
}: {
  entity: MailEntity;
  compose: MailCompose;
  onBusy: (busy: boolean) => void;
  onSent: (message: MailMessage) => void;
}) {
  const form = useApiForm(sendFormSchema, sendFormDefaults(compose));
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const send = useSendDocument(entity);
  const { errors } = form.formState;
  useEffect(() => {
    onBusy(send.isPending);
  }, [send.isPending, onBusy]);

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      onSent(await send.mutateAsync(sendRequest(entity, values)));
    } catch (error) {
      setNotice(noticeOf(error) ?? applyApiError(form, error, SEND_FIELDS));
    }
  });

  const field = (name: keyof SendFormInput) => form.register(name);
  const sender = compose.from ? `${compose.from.name} <${compose.from.email}>` : '–';

  return (
    <form
      id={FORM_ID}
      noValidate
      aria-label={deliveryText('dialogTitle')}
      className="m-0 flex flex-col gap-4"
      onSubmit={(event) => {
        void onSubmit(event);
      }}
    >
      <FormBanner notice={notice} />
      <KeyValueList
        items={[
          { label: deliveryText('from'), value: sender },
          {
            label: deliveryText('attachment'),
            value: compose.attachment
              ? deliveryText('attachmentLine', {
                  name: compose.attachment.name,
                  size: fileSize(compose.attachment.sizeBytes),
                })
              : '–',
          },
        ]}
      />
      {compose.to.length === 0 ? (
        <Banner variant="inline" tone="warning" title={deliveryText('toMissing')} />
      ) : null}
      <FormField
        label={deliveryText('to')}
        hint={deliveryText('recipientsHint', { max: 10 })}
        error={errors.to?.message}
        required
      >
        <Input type="text" inputMode="email" autoComplete="off" {...field('to')} />
      </FormField>
      <FormField label={deliveryText('cc')} error={errors.cc?.message}>
        <Input type="text" inputMode="email" autoComplete="off" {...field('cc')} />
      </FormField>
      <FormField label={deliveryText('bcc')} error={errors.bcc?.message}>
        <Input type="text" inputMode="email" autoComplete="off" {...field('bcc')} />
      </FormField>
      <FormField label={deliveryText('subject')} error={errors.subject?.message} required>
        <Input maxLength={200} {...field('subject')} />
      </FormField>
      <FormField
        label={deliveryText('body')}
        hint={deliveryText('bodyHint')}
        error={errors.body?.message}
      >
        <Input multiline="auto" {...field('body')} />
      </FormField>
      {compose.missingPlaceholders.length > 0 ? (
        <Banner
          variant="inline"
          tone="warning"
          title={deliveryText('missingPlaceholders', {
            names: compose.missingPlaceholders.join(', '),
          })}
        />
      ) : null}
    </form>
  );
}

/** The codes of the delivery module in German; others go the general way. */
function noticeOf(error: unknown): ErrorNotice | null {
  if (!isApiError(error)) return null;
  const title = deliveryText('sendFailed');
  switch (error.code) {
    case 'MAIL_ACCOUNT_MISSING':
      return { title, text: deliveryText('errorNoAccount') };
    case 'MAIL_ACCOUNT_NOT_VERIFIED':
      return { title, text: deliveryText('errorNotVerified') };
    case 'MAIL_DOCUMENT_NOT_FINALIZED':
      return { title, text: deliveryText('errorNotFinalized') };
    default:
      return null;
  }
}
