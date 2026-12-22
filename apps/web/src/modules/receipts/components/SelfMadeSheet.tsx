// An own receipt (SCR-33, RCP-20, R-GOBD-09): when there is no receipt from the other side, the
// person writes down what was bought, from whom and why there is no original. The sheet makes a
// draft (`POST /` with `self_made`) and fills it (`PUT`); the editor opens with a card "Eigenbeleg"
// instead of a file. The variant "Homeoffice" of the screen is not part of this package.
import type { ReceiptDirection } from '@billjack/contracts';
import { useState } from 'react';
import { Controller } from 'react-hook-form';
import { z } from 'zod';
import { isApiError, readEmpty, useApiClient } from '../../../api/index.ts';
import { apiErrorNotice, FormBanner, useApiForm, type ErrorNotice } from '../../../forms/index.ts';
import {
  Button,
  Checkbox,
  DateInput,
  FormField,
  FormSection,
  Input,
  MoneyInput,
  Sheet,
  SheetClose,
  SheetContent,
} from '../../../ui/index.ts';
import { CategoryPicker } from '../../categories/public.ts';
import { saveDraft, useCreateDraft } from '../api.ts';
import { today } from '../dates.ts';
import { contentOf, emptyItem, formOfReceipt } from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';

const FORM_ID = 'self-made-form';

const schema = z
  .object({
    date: z.string(),
    amountCents: z.number().int().nullable(),
    recipient: z.string().trim().max(200),
    categoryId: z.string(),
    occasion: z.string().trim().max(500),
    reason: z.string().trim().max(500),
    confirmed: z.boolean(),
  })
  .superRefine((value, ctx) => {
    const missing = (path: keyof typeof value) => {
      ctx.addIssue({ code: 'custom', path: [path], message: receiptText('selfMadeRequired') });
    };
    if (value.date === '') missing('date');
    if (value.recipient === '') missing('recipient');
    if (value.categoryId === '') missing('categoryId');
    if (value.occasion === '') missing('occasion');
    if (value.reason === '') missing('reason');
    if (value.amountCents === null || value.amountCents < 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountCents'],
        message: receiptText('selfMadeAmountInvalid'),
      });
    }
    if (!value.confirmed) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmed'],
        message: receiptText('selfMadeConfirmRequired'),
      });
    }
  });
type Values = z.infer<typeof schema>;

type Props = {
  direction: ReceiptDirection;
  onClose: () => void;
  /** The draft is made and filled; the person goes on in its editor. */
  onCreated: (receiptId: string) => void;
};

export function SelfMadeSheet({ direction, onClose, onCreated }: Props) {
  const client = useApiClient();
  const create = useCreateDraft();
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [unreadable, setUnreadable] = useState({ date: false, amount: false });
  const form = useApiForm(schema, {
    date: today(),
    amountCents: null,
    recipient: '',
    categoryId: '',
    occasion: '',
    reason: '',
    confirmed: false,
  } satisfies Values);
  const { errors } = form.formState;

  const onValid = async (values: Values) => {
    setNotice(null);
    if (unreadable.date || unreadable.amount || values.amountCents === null) return;
    let createdId: string | null = null;
    try {
      const created = await create.mutateAsync({ source: 'self_made', direction });
      createdId = created.id;
      const state = formOfReceipt(created);
      const { content } = contentOf({
        ...state,
        receiptDate: values.date,
        counterpartyName: values.recipient,
        selfMade: { occasion: values.occasion, reason: values.reason },
        items: [
          emptyItem({
            categoryId: values.categoryId,
            amountCents: values.amountCents,
            description: values.occasion.slice(0, 500),
          }),
        ],
      });
      await saveDraft(client, created.id, created.revision, content);
      onCreated(created.id);
    } catch (error) {
      // Do not leave an empty draft behind when filling it failed.
      if (createdId !== null) {
        try {
          await readEmpty(
            await client.api.v1.receipts[':id'].$delete({ param: { id: createdId } }),
          );
        } catch {
          // The draft stays in "Entwürfe"; the person can discard it there.
        }
      }
      setNotice(
        isApiError(error) && error.status >= 500
          ? apiErrorNotice(error)
          : { title: receiptText('selfMadeFailed') },
      );
    }
  };

  const submitting = form.formState.isSubmitting;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        title={receiptText('selfMadeTitle')}
        meta={receiptText('selfMadeMeta')}
        footer={
          <>
            <SheetClose asChild>
              <Button variant="secondary" disabled={submitting}>
                {receiptText('selfMadeCancel')}
              </Button>
            </SheetClose>
            <Button
              variant="primary"
              type="submit"
              form={FORM_ID}
              shortcut="⌘↵"
              loading={submitting}
              data-sheet-main
            >
              {receiptText('selfMadeCreate')}
            </Button>
          </>
        }
      >
        <form
          id={FORM_ID}
          noValidate
          className="m-0 flex flex-col"
          onSubmit={(event) => {
            void form.handleSubmit(onValid)(event);
          }}
        >
          <FormBanner notice={notice} />
          <p className="text-body m-0 mb-4 text-muted">{receiptText('selfMadeLead')}</p>
          <FormSection title={receiptText('selfMadeTitle')} columns="2">
            <FormField label={receiptText('selfMadeDate')} required error={errors.date?.message}>
              <Controller
                control={form.control}
                name="date"
                render={({ field }) => (
                  <DateInput
                    value={field.value === '' ? null : field.value}
                    presets={[]}
                    onValueChange={(value) => {
                      field.onChange(value ?? '');
                    }}
                    onBlur={field.onBlur}
                    onUnreadableChange={(value) => {
                      setUnreadable((state) => ({ ...state, date: value }));
                    }}
                  />
                )}
              />
            </FormField>
            <FormField
              label={receiptText('selfMadeAmount')}
              required
              error={errors.amountCents?.message}
            >
              <Controller
                control={form.control}
                name="amountCents"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                    onUnreadableChange={(value) => {
                      setUnreadable((state) => ({ ...state, amount: value }));
                    }}
                  />
                )}
              />
            </FormField>
            <FormField
              label={receiptText('selfMadeRecipient')}
              hint={receiptText('selfMadeRecipientHint')}
              required
              error={errors.recipient?.message}
              className="col-span-full"
            >
              <Input {...form.register('recipient')} maxLength={200} />
            </FormField>
            <FormField
              label={receiptText('selfMadeCategory')}
              required
              error={errors.categoryId?.message}
              className="col-span-full"
            >
              <Controller
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <CategoryPicker
                    value={field.value === '' ? null : field.value}
                    direction={direction}
                    onValueChange={(id) => {
                      field.onChange(id);
                    }}
                  />
                )}
              />
            </FormField>
            <FormField
              label={receiptText('selfMadeOccasion')}
              hint={receiptText('selfMadeOccasionHint')}
              required
              error={errors.occasion?.message}
              className="col-span-full"
            >
              <Input {...form.register('occasion')} multiline rows={3} maxLength={500} />
            </FormField>
            <FormField
              label={receiptText('selfMadeReason')}
              hint={receiptText('selfMadeReasonHint')}
              required
              error={errors.reason?.message}
              className="col-span-full"
            >
              <Input {...form.register('reason')} maxLength={500} />
            </FormField>
          </FormSection>
          <Controller
            control={form.control}
            name="confirmed"
            render={({ field }) => (
              <Checkbox
                label={receiptText('selfMadeConfirm')}
                checked={field.value}
                invalid={errors.confirmed !== undefined}
                onCheckedChange={field.onChange}
              />
            )}
          />
          {errors.confirmed ? (
            <p role="alert" className="text-meta m-0 mt-1 text-status-critical">
              {receiptText('selfMadeConfirmRequired')}
            </p>
          ) : null}
        </form>
      </SheetContent>
    </Sheet>
  );
}
