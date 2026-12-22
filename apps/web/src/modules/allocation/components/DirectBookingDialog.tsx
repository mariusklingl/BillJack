// Booking a bank line straight on a category, without a document (ALC-05, R-ZUO-05, SCR-43). Only
// categories that allow direct booking and fit the direction of the money are offered; the server
// checks both again.
import type { Category, Transaction } from '@billjack/contracts';
import { useMemo, useState } from 'react';
import {
  Banner,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  formatDate,
  formatMoney,
  Input,
  MoneyInput,
  Select,
  toast,
  type SelectOption,
} from '../../../ui/index.ts';
import { allocationText } from '../allocation.messages.ts';
import { useBookDirect } from '../api.ts';
import { allocationNotice, type AllocationNotice } from '../errors.ts';

/** Categories for direct booking, by direction of the money (R-ZUO-05). */
export function directCategories(
  categories: readonly Category[],
  moneyIn: boolean,
): readonly Category[] {
  const fitting: readonly string[] = moneyIn
    ? ['income', 'private_deposit', 'neutral']
    : ['expense', 'private_withdrawal', 'neutral'];
  return categories.filter(
    (category) =>
      category.allowsDirect && category.archivedAt === null && fitting.includes(category.direction),
  );
}

export type DirectBookingDialogProps = {
  readonly line: Transaction;
  readonly categories: readonly Category[];
  /** The suggestion this booking confirms. */
  readonly suggestionId?: string | undefined;
  readonly initialCategoryId?: string | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

export function DirectBookingDialog({
  line,
  categories,
  suggestionId,
  initialCategoryId = null,
  onClose,
  onDone,
}: DirectBookingDialogProps) {
  const book = useBookDirect();
  const options = useMemo(
    () => directCategories(categories, line.amountCents > 0),
    [categories, line.amountCents],
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    options.some((category) => category.id === initialCategoryId) ? initialCategoryId : null,
  );
  const [amount, setAmount] = useState<number | null>(line.openCents);
  const [unreadable, setUnreadable] = useState(false);
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState<AllocationNotice | null>(null);
  const category = options.find((one) => one.id === categoryId) ?? null;

  const selectOptions: readonly SelectOption[] = options.map((one) => ({
    value: one.id,
    label: one.name,
    ...(one.placement
      ? { meta: allocationText('directEuer', { line: one.placement.lineNo }) }
      : {}),
  }));

  const problem = (): string | null => {
    if (categoryId === null) return allocationText('directNeedCategory');
    if (unreadable || amount === null || amount < 1) return allocationText('directNeedAmount');
    if (amount > line.openCents) {
      return allocationText('directTooMuch', { amount: formatMoney(line.openCents) });
    }
    return null;
  };
  const shown = submitted ? problem() : null;

  const confirm = async () => {
    setSubmitted(true);
    setNotice(null);
    if (problem() !== null || categoryId === null || amount === null || book.isPending) return;
    try {
      await book.mutateAsync({
        transactionId: line.id,
        categoryId,
        amountCents: amount,
        ...(suggestionId ? { suggestionId } : {}),
        applyTenDayRule: false,
        note: note.trim() === '' ? null : note.trim(),
      });
    } catch (error) {
      setNotice(allocationNotice(error));
      return;
    }
    toast({ tone: 'positive', title: allocationText('directDone') });
    onDone();
  };

  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open && !book.isPending) onClose();
      }}
    >
      <DialogContent
        busy={book.isPending}
        title={allocationText('directTitle')}
        description={allocationText('directDescription', {
          name: line.counterpartyName ?? allocationText('panelNoName'),
          date: formatDate(line.bookingDate),
          amount: formatMoney(line.amountCents),
        })}
        footer={
          <DialogFooter
            confirm={{
              label: category
                ? allocationText('directConfirm', { name: category.name })
                : allocationText('directConfirmGeneric'),
              shortcut: '⌘↵',
              loading: book.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          {notice ? (
            <Banner variant="inline" tone="critical" title={notice.title}>
              {notice.text}
            </Banner>
          ) : null}
          {shown ? <Banner variant="inline" tone="warning" title={shown} /> : null}
          {options.length === 0 ? (
            <Banner variant="inline" tone="info" title={allocationText('directNone')} />
          ) : (
            <FormField
              label={allocationText(
                line.amountCents > 0 ? 'directCategoryIn' : 'directCategoryOut',
              )}
            >
              <Select
                options={selectOptions}
                {...(categoryId ? { value: categoryId } : {})}
                placeholder={allocationText('directCategory')}
                onValueChange={setCategoryId}
              />
            </FormField>
          )}
          {category ? (
            <p className="text-meta m-0 text-muted">
              {category.placement
                ? allocationText('directEuer', { line: category.placement.lineNo })
                : allocationText('directNoEuer')}
            </p>
          ) : null}
          <FormField
            label={allocationText('directAmount')}
            hint={allocationText('directAmountHint')}
          >
            <MoneyInput
              className="w-field-min"
              value={amount}
              onValueChange={setAmount}
              onUnreadableChange={setUnreadable}
            />
          </FormField>
          <FormField label={allocationText('directNote')} hint={allocationText('directNoteHint')}>
            <Input
              value={note}
              maxLength={500}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </FormField>
          <p className="text-meta m-0 text-muted">{allocationText('directConsequence')}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
