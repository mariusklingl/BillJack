import type { CompanyBankDetail, companyBankDetailRequestSchema } from '@billjack/contracts';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller } from 'react-hook-form';
import type { z } from 'zod';
import { applyApiError, FormBanner, useApiForm, type ErrorNotice } from '../../../forms/index.ts';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
  Sheet,
  SheetContent,
  Switch,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { useBankDetailsQuery, useSettingsMutation } from '../api.ts';
import { BANK_FIELDS, bankFormSchema } from '../company-form.ts';
import { settingsText } from '../settings.messages.ts';

type SaveBody = z.output<typeof companyBankDetailRequestSchema>;

const EMPTY = { bankName: '', holder: '', iban: '', bic: '', showOnDocuments: false };

/** Bankverbindungen (SET-03): list, add and edit in a sheet, delete after a confirmation. */
export function BankDetailsSection({ canManage }: { canManage: boolean }) {
  const query = useBankDetailsQuery();
  const [editing, setEditing] = useState<CompanyBankDetail | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CompanyBankDetail | null>(null);
  const remove = useSettingsMutation((api, id: string) => api.bankDetails.remove(id));
  const items = query.data?.items ?? [];

  const columns: DataTableColumn<CompanyBankDetail>[] = [
    { key: 'bank', header: settingsText('bankColName'), cell: (row) => row.bankName },
    { key: 'holder', header: settingsText('bankColHolder'), cell: (row) => row.holder },
    { key: 'iban', header: settingsText('bankColIban'), cell: (row) => row.iban, nowrap: true },
    { key: 'bic', header: settingsText('bankColBic'), cell: (row) => row.bic ?? '–', nowrap: true },
    {
      key: 'shown',
      header: settingsText('bankColShown'),
      cell: (row) =>
        row.showOnDocuments ? (
          <Badge tone="positive">{settingsText('bankOnDocuments')}</Badge>
        ) : (
          '–'
        ),
    },
  ];

  const state = query.isPending
    ? ({ kind: 'loading', what: settingsText('bankTitle') } as const)
    : query.isError
      ? ({
          kind: 'error',
          title: settingsText('loadFailed'),
          description: settingsText('loadFailedText'),
          onRetry: () => {
            void query.refetch();
          },
        } as const)
      : items.length === 0
        ? ({
            kind: 'empty',
            title: settingsText('bankEmptyTitle'),
            description: settingsText('bankEmptyText'),
          } as const)
        : ({ kind: 'ready' } as const);

  return (
    <Card
      title={settingsText('bankTitle')}
      meta={
        canManage ? (
          <Button
            variant="secondary"
            size="sm"
            icon={Plus}
            onClick={() => {
              setEditing('new');
            }}
          >
            {settingsText('bankAdd')}
          </Button>
        ) : undefined
      }
    >
      <Card.Section>
        <p className="m-0 text-muted">{settingsText('bankDescription')}</p>
        <DataTable
          label={settingsText('bankTitle')}
          columns={columns}
          data={items}
          getRowId={(row) => row.id}
          state={state}
          rowActions={
            canManage
              ? {
                  visible: 'always',
                  render: (row) => (
                    <>
                      <Button
                        variant="quiet"
                        size="sm"
                        icon={Pencil}
                        aria-label={settingsText('bankEditLabel', { name: row.bankName })}
                        onClick={() => {
                          setEditing(row);
                        }}
                      >
                        {settingsText('edit')}
                      </Button>
                      <Button
                        variant="quiet"
                        size="sm"
                        icon={Trash2}
                        aria-label={settingsText('bankDeleteLabel', { name: row.bankName })}
                        onClick={() => {
                          setDeleting(row);
                        }}
                      >
                        {settingsText('remove')}
                      </Button>
                    </>
                  ),
                }
              : undefined
          }
        />
      </Card.Section>

      <Sheet
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        {editing !== null ? (
          <BankDetailSheet
            key={editing === 'new' ? 'new' : editing.id}
            detail={editing === 'new' ? null : editing}
            onDone={() => {
              setEditing(null);
            }}
          />
        ) : null}
      </Sheet>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <DialogContent
          title={settingsText('bankDeleteTitle')}
          description={settingsText('bankDeleteText', { name: deleting?.bankName ?? '' })}
          tone="critical"
          busy={remove.isPending}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={settingsText('cancel')}
              confirm={{
                label: settingsText('remove'),
                loading: remove.isPending,
                onClick: () => {
                  if (!deleting) return;
                  remove.mutate(deleting.id, {
                    onSuccess: () => {
                      setDeleting(null);
                      toast({ tone: 'positive', title: settingsText('bankDeleted') });
                    },
                  });
                },
              }}
            />
          }
        />
      </Dialog>
    </Card>
  );
}

const FORM_ID = 'bank-detail-form';

function BankDetailSheet({
  detail,
  onDone,
}: {
  detail: CompanyBankDetail | null;
  onDone: () => void;
}) {
  const form = useApiForm(
    bankFormSchema,
    detail
      ? {
          bankName: detail.bankName,
          holder: detail.holder,
          iban: detail.iban,
          bic: detail.bic ?? '',
          showOnDocuments: detail.showOnDocuments,
        }
      : EMPTY,
  );
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const save = useSettingsMutation((api, values: { id: string | null; body: SaveBody }) =>
    values.id
      ? api.bankDetails.update(values.id, values.body)
      : api.bankDetails.create(values.body),
  );
  const { errors } = form.formState;
  const { setFocus } = form;
  useEffect(() => {
    setFocus('bankName');
  }, [setFocus]);

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await save.mutateAsync({ id: detail?.id ?? null, body: values });
      toast({ tone: 'positive', title: settingsText('bankSaved') });
      onDone();
    } catch (error) {
      setNotice(applyApiError(form, error, BANK_FIELDS));
    }
  });

  return (
    <SheetContent
      title={detail ? settingsText('bankEdit') : settingsText('bankAdd')}
      footer={
        <>
          <Button variant="secondary" onClick={onDone}>
            {settingsText('cancel')}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            shortcut="⌘↵"
            data-sheet-main=""
            loading={save.isPending}
          >
            {settingsText('save')}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        className="m-0 flex flex-col gap-4"
        onSubmit={(event) => {
          void onSubmit(event);
        }}
      >
        <FormBanner notice={notice} />
        <FormField label={settingsText('bankFieldName')} error={errors.bankName?.message}>
          <Input {...form.register('bankName')} />
        </FormField>
        <FormField label={settingsText('bankFieldHolder')} error={errors.holder?.message}>
          <Input {...form.register('holder')} />
        </FormField>
        <FormField label={settingsText('bankFieldIban')} error={errors.iban?.message}>
          <Input spellCheck={false} autoComplete="off" {...form.register('iban')} />
        </FormField>
        <FormField
          label={settingsText('bankFieldBic')}
          hint={settingsText('bankFieldBicHint')}
          error={errors.bic?.message}
        >
          <Input spellCheck={false} autoComplete="off" {...form.register('bic')} />
        </FormField>
        <Controller
          control={form.control}
          name="showOnDocuments"
          render={({ field }) => (
            <Switch
              layout="between"
              label={settingsText('bankFieldShow')}
              description={settingsText('bankFieldShowHint')}
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />
      </form>
    </SheetContent>
  );
}
