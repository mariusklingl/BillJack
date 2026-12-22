// Create and edit a payment account (SCR-45): a bank account (IBAN, import profile) or a cash box.
import {
  isValidIban,
  normalizeIban,
  SELECTABLE_IMPORT_PROFILES,
  type CreatePaymentAccountRequest,
  type PaymentAccount,
  type UpdatePaymentAccountRequest,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { Controller } from 'react-hook-form';
import { z } from 'zod';
import { isApiError, useApiClient } from '../../../api/index.ts';
import {
  apiErrorNotice,
  applyApiError,
  FormBanner,
  useApiForm,
  type ErrorNotice,
} from '../../../forms/index.ts';
import {
  Banner,
  Button,
  DateInput,
  FormField,
  FormSection,
  formatDate,
  formatMoney,
  Input,
  KeyValueList,
  MoneyInput,
  SegmentedControl,
  Select,
  Sheet,
  SheetClose,
  SheetContent,
  toast,
} from '../../../ui/index.ts';
import { importMappingOptions, useArchiveAccount, useSaveAccount } from '../api.ts';
import { bankText } from '../bank.messages.ts';

const FORM_ID = 'account-form';

const accountSchema = z
  .object({
    kind: z.enum(['bank', 'cash']),
    name: z.string().max(80),
    iban: z.string().max(60),
    importProfile: z.enum(SELECTABLE_IMPORT_PROFILES),
    openingBalanceCents: z.number().int().nullable(),
    openingDate: z.string(),
    bankBalanceCents: z.number().int().nullable(),
    bankBalanceDate: z.string(),
  })
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    if (value.name.trim() === '') issue('name', bankText('needName'));
    if (value.kind === 'bank') {
      if (value.iban.trim() === '') issue('iban', bankText('needIban'));
      else if (!isValidIban(normalizeIban(value.iban))) issue('iban', bankText('badIban'));
    }
    if ((value.bankBalanceCents === null) !== (value.bankBalanceDate === '')) {
      issue('bankBalanceDate', bankText('pairBankBalance'));
    }
  });
type AccountValues = z.infer<typeof accountSchema>;

const KNOWN_FIELDS = [
  'name',
  'iban',
  'openingBalanceCents',
  'openingDate',
  'bankBalanceCents',
  'bankBalanceDate',
] as const satisfies readonly (keyof AccountValues)[];

function defaults(account: PaymentAccount | undefined): AccountValues {
  return {
    kind: account?.kind === 'cash' ? 'cash' : 'bank',
    name: account?.name ?? '',
    iban: account?.iban ?? '',
    importProfile: account?.importProfile ?? 'n26_csv',
    openingBalanceCents: account?.openingBalanceCents ?? 0,
    openingDate: account?.openingDate ?? '',
    bankBalanceCents: account?.bankBalanceCents ?? null,
    bankBalanceDate: account?.bankBalanceDate ?? '',
  };
}

export type AccountSheetProps = {
  /** The account to edit; without it a new one is created. */
  account?: PaymentAccount | undefined;
  /** Start with a cash box (the "Barkasse" path) – only for a new account. */
  initialKind?: 'bank' | 'cash';
  onClose: () => void;
  onSaved?: ((account: PaymentAccount) => void) | undefined;
};

export function AccountSheet({ account, initialKind, onClose, onSaved }: AccountSheetProps) {
  const form = useApiForm(accountSchema, {
    ...defaults(account),
    ...(account || !initialKind ? {} : { kind: initialKind }),
  });
  const save = useSaveAccount(account?.id ?? null);
  const archive = useArchiveAccount(account?.id ?? '');
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const { errors } = form.formState;
  const kind = form.watch('kind');
  const editing = account !== undefined;
  const ibanLocked = editing && account.transactionCount > 0;
  const isSystem = account !== undefined && account.systemKey !== null;
  const isBank = kind === 'bank';

  const onValid = async (values: AccountValues) => {
    setNotice(null);
    if (unreadable) return;
    const balance = {
      openingBalanceCents: values.openingBalanceCents ?? 0,
      openingDate: values.openingDate === '' ? null : values.openingDate,
      bankBalanceCents: values.bankBalanceCents,
      bankBalanceDate: values.bankBalanceDate === '' ? null : values.bankBalanceDate,
    };
    try {
      let saved: PaymentAccount;
      if (editing) {
        const body: UpdatePaymentAccountRequest = {
          name: values.name.trim(),
          ...balance,
          ...(isSystem || ibanLocked || !isBank ? {} : { iban: normalizeIban(values.iban) }),
          ...(isBank && !isSystem ? { importProfile: values.importProfile } : {}),
        };
        saved = await save.mutateAsync(body);
      } else {
        const body: CreatePaymentAccountRequest = {
          name: values.name.trim(),
          kind: values.kind,
          iban: isBank ? normalizeIban(values.iban) : null,
          importProfile: isBank ? values.importProfile : null,
          ...balance,
        };
        saved = await save.mutateAsync(body);
      }
      toast({ tone: 'positive', title: bankText(editing ? 'accountSaved' : 'accountCreated') });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'BANK_ACCOUNT_NAME_TAKEN') {
        form.setError('name', { type: 'server', message: bankText('accountNameTaken') });
        form.setFocus('name');
        return;
      }
      if (isApiError(error) && error.code === 'BANK_ACCOUNT_IBAN_LOCKED') {
        form.setError('iban', { type: 'server', message: bankText('accountIbanLockedError') });
        return;
      }
      if (isApiError(error) && error.code === 'BANK_CASH_BALANCE_NEGATIVE') {
        form.setError('openingBalanceCents', {
          type: 'server',
          message: bankText('cashNegative'),
        });
        return;
      }
      setNotice(applyApiError(form, error, KNOWN_FIELDS) ?? apiErrorNotice(error));
    }
  };

  const toggleArchive = async (archived: boolean) => {
    setNotice(null);
    try {
      await archive.mutateAsync(archived);
      toast({
        tone: 'positive',
        title: bankText(archived ? 'accountArchivedToast' : 'accountUnarchived'),
      });
      onClose();
    } catch (error) {
      setNotice(
        isApiError(error) && error.code === 'BANK_ACCOUNT_NOT_ARCHIVABLE'
          ? { title: bankText('accountNotArchivable') }
          : apiErrorNotice(error),
      );
    }
  };

  const submitting = form.formState.isSubmitting;
  const archivedAccount = account !== undefined && account.archivedAt !== null;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        title={
          account
            ? bankText('accountEditTitle', { name: account.name })
            : bankText('accountCreateTitle')
        }
        meta={
          account
            ? bankText('accountEditMeta', { balance: formatMoney(account.balanceCents) })
            : bankText('accountCreateMeta')
        }
        footerStart={
          account && !isSystem ? (
            <Button
              variant="secondary"
              loading={archive.isPending}
              onClick={() => {
                void toggleArchive(!archivedAccount);
              }}
            >
              {bankText(archivedAccount ? 'accountUnarchive' : 'accountArchive')}
            </Button>
          ) : undefined
        }
        footer={
          <>
            <SheetClose asChild>
              <Button variant="secondary" disabled={submitting}>
                {bankText('cancel')}
              </Button>
            </SheetClose>
            <Button
              variant="primary"
              type="submit"
              form={FORM_ID}
              shortcut="⌘↵"
              loading={submitting}
              disabled={archivedAccount}
              data-sheet-main
            >
              {bankText(editing ? 'accountSave' : 'accountCreate')}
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
          {archivedAccount ? (
            <Banner variant="inline" tone="locked" title={bankText('accountArchivedNote')} />
          ) : null}
          <FormBanner notice={notice} />
          <FormSection title={bankText('accountKind')} columns="1">
            {editing ? null : (
              <Controller
                control={form.control}
                name="kind"
                render={({ field }) => (
                  <SegmentedControl
                    aria-label={bankText('accountKind')}
                    value={field.value}
                    onValueChange={field.onChange}
                    items={[
                      { value: 'bank', label: bankText('kindBank') },
                      { value: 'cash', label: bankText('kindCash') },
                    ]}
                  />
                )}
              />
            )}
            <FormField
              label={bankText('accountName')}
              required
              hint={bankText('accountNameHint')}
              error={errors.name?.message}
            >
              <Input {...form.register('name')} maxLength={80} readOnly={archivedAccount} />
            </FormField>
            {isBank && !isSystem ? (
              <>
                <FormField
                  label={bankText('accountIban')}
                  required
                  hint={ibanLocked ? bankText('accountIbanLocked') : undefined}
                  error={errors.iban?.message}
                >
                  <Input
                    {...form.register('iban')}
                    readOnly={ibanLocked || archivedAccount}
                    autoComplete="off"
                  />
                </FormField>
                <FormField label={bankText('accountProfile')} hint={bankText('accountProfileHint')}>
                  <Controller
                    control={form.control}
                    name="importProfile"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={(value) => {
                          const profile = SELECTABLE_IMPORT_PROFILES.find((item) => item === value);
                          if (profile) field.onChange(profile);
                        }}
                        options={[
                          { value: 'n26_csv', label: bankText('profileN26') },
                          { value: 'camt053', label: bankText('profileCamt') },
                          { value: 'custom_csv', label: bankText('profileCustom') },
                        ]}
                        disabled={archivedAccount}
                      />
                    )}
                  />
                </FormField>
                {account?.importProfile === 'custom_csv' ? (
                  <MappingSummary accountId={account.id} archived={archivedAccount} />
                ) : null}
              </>
            ) : null}
          </FormSection>
          <FormSection title={bankText('accountBalanceSection')} columns="2">
            <FormField
              label={bankText('accountOpening')}
              hint={bankText('accountOpeningHint')}
              error={errors.openingBalanceCents?.message}
            >
              <Controller
                control={form.control}
                name="openingBalanceCents"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                    allowNegative={isBank}
                    onUnreadableChange={setUnreadable}
                  />
                )}
              />
            </FormField>
            <FormField
              label={bankText('accountOpeningDate')}
              hint={bankText('accountOpeningDateHint')}
            >
              <Controller
                control={form.control}
                name="openingDate"
                render={({ field }) => (
                  <DateInput
                    value={field.value === '' ? null : field.value}
                    onValueChange={(value) => {
                      field.onChange(value ?? '');
                    }}
                    onBlur={field.onBlur}
                  />
                )}
              />
            </FormField>
            {isBank ? (
              <>
                <FormField
                  label={bankText('accountBankBalance')}
                  hint={bankText('accountBankBalanceHint')}
                >
                  <Controller
                    control={form.control}
                    name="bankBalanceCents"
                    render={({ field }) => (
                      <MoneyInput
                        value={field.value}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        allowNegative
                      />
                    )}
                  />
                </FormField>
                <FormField
                  label={bankText('accountBankDate')}
                  error={errors.bankBalanceDate?.message}
                >
                  <Controller
                    control={form.control}
                    name="bankBalanceDate"
                    render={({ field }) => (
                      <DateInput
                        value={field.value === '' ? null : field.value}
                        onValueChange={(value) => {
                          field.onChange(value ?? '');
                        }}
                        onBlur={field.onBlur}
                      />
                    )}
                  />
                </FormField>
              </>
            ) : null}
          </FormSection>
          <Banner variant="inline" tone="info" title={bankText('accountBalanceRule')} />
        </form>
      </SheetContent>
    </Sheet>
  );
}

/**
 * The stored column mapping of a `custom_csv` account: when and by whom it
 * was set, and the way to set it anew – on the import page, with a file to check it against.
 */
function MappingSummary({ accountId, archived }: { accountId: string; archived: boolean }) {
  const client = useApiClient();
  const navigate = useNavigate();
  const query = useQuery(importMappingOptions(client, accountId));
  const mapping = query.data?.mapping;
  const value = query.isError
    ? bankText('mappingLoadError')
    : mapping === undefined
      ? '…'
      : mapping === null
        ? bankText('mappingNone')
        : mapping.createdByName
          ? bankText('mappingSetBy', {
              date: formatDate(mapping.validFrom.slice(0, 10)),
              name: mapping.createdByName,
            })
          : bankText('mappingSet', { date: formatDate(mapping.validFrom.slice(0, 10)) });
  return (
    <section className="flex flex-col gap-2" aria-label={bankText('mappingSummaryLabel')}>
      <KeyValueList
        items={[
          {
            label: bankText('mappingLabel'),
            value,
            ...(mapping ? { sub: mapping.header.join(', ') } : {}),
          },
        ]}
      />
      {mapping && !archived ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void navigate({ to: '/bank/import', search: { account: accountId, remap: 1 } });
            }}
          >
            {bankText('mappingRedo')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
