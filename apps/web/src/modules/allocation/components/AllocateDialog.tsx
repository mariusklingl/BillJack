// Allocating a bank line to one or several documents (ALC-03, ALC-04, R-ZUO-01 … R-ZUO-04):
// partial amounts per document, the rest of the line shown live, the offer to write off a small
// difference, the ten-day rule and – rarely – another day for the EÜR year. Everything that
// counts is checked by the server; this dialog only keeps people from sending nonsense.
import type { AllocateRequest, Transaction } from '@billjack/contracts';
import { useMemo, useState } from 'react';
import {
  Amount,
  Banner,
  Checkbox,
  DateInput,
  Dialog,
  DialogContent,
  DialogFooter,
  Disclosure,
  FormField,
  formatMoney,
  Input,
  MoneyInput,
  Switch,
  toast,
} from '../../../ui/index.ts';
import { useAllocate, useCloseRest } from '../api.ts';
import { allocationText } from '../allocation.messages.ts';
import { restOfLine, splitLine, sumOf, writeoffOffer } from '../amounts.ts';
import { allocationNotice, type AllocationNotice } from '../errors.ts';

/** A document the line is allocated to: what the dialog needs to show and to check. */
export type AllocateTarget = {
  readonly type: 'invoice' | 'receipt';
  /** A correction that owes a refund: the ten-day rule never moves it (R-EUR-06). */
  readonly isCorrection: boolean;
  readonly id: string;
  readonly number: string | null;
  readonly counterpartyName: string | null;
  readonly openCents: number;
  /** A receipt in foreign currency (R-BEL-05): its payment may differ from the estimate. */
  readonly original?: { readonly amountCents: number; readonly currency: string } | null;
};

export type AllocateDialogProps = {
  readonly line: Transaction;
  readonly targets: readonly AllocateTarget[];
  /** The suggestion this allocation confirms. */
  readonly suggestionId?: string | undefined;
  /** `writeoffLimitCents` of the company settings (R-ZUO-04). */
  readonly writeoffLimitCents: number;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

const labelOf = (target: AllocateTarget): string => target.number ?? allocationText('candNoNumber');

export function AllocateDialog({
  line,
  targets,
  suggestionId,
  writeoffLimitCents,
  onClose,
  onDone,
}: AllocateDialogProps) {
  const allocate = useAllocate();
  const closeRest = useCloseRest();
  const initial = useMemo(() => splitLine(line.openCents, targets), [line.openCents, targets]);
  const [amounts, setAmounts] = useState<Record<string, number | null>>(initial);
  const [unreadable, setUnreadable] = useState<Record<string, boolean>>({});
  const [writeoff, setWriteoff] = useState(false);
  const [reason, setReason] = useState(allocationText('allocateWriteoffReasonDefault'));
  const [tenDay, setTenDay] = useState(true);
  const [recognizedOn, setRecognizedOn] = useState<string | null>(null);
  const [recognizedReason, setRecognizedReason] = useState('');
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState<AllocationNotice | null>(null);
  // R-BEL-05: one receipt in foreign currency – the payment is what counts, confirmed as paid.
  const foreign =
    targets.length === 1 && targets[0]?.type === 'receipt' && (targets[0].original ?? null) !== null
      ? targets[0]
      : null;
  const [paidInFull, setPaidInFull] = useState(false);

  const numeric = useMemo(
    () => Object.fromEntries(targets.map((target) => [target.id, amounts[target.id] ?? 0])),
    [amounts, targets],
  );
  const rest = restOfLine(line.openCents, numeric);
  const offer = paidInFull ? null : writeoffOffer(numeric, targets, writeoffLimitCents);
  // R-EUR-06 moves recurring receipts and recurring invoices; the refund of a correction never.
  const canMoveYear = targets.some((target) => !target.isCorrection);
  const differentDay = recognizedOn !== null && recognizedOn !== line.bookingDate;
  const busy = allocate.isPending || closeRest.isPending;

  const problems = (): string | null => {
    if (Object.values(unreadable).some(Boolean)) return allocationText('allocateNeedAmount');
    for (const target of targets) {
      const amount = amounts[target.id] ?? null;
      if (amount === null || amount < 1) return allocationText('allocateNeedAmount');
      if (amount > target.openCents && !(paidInFull && target.id === foreign?.id)) {
        return allocationText('allocateTooMuchDocument', {
          number: labelOf(target),
          amount: formatMoney(target.openCents),
        });
      }
    }
    if (rest < 0) {
      return allocationText('allocateTooMuchLine', { amount: formatMoney(line.openCents) });
    }
    if (writeoff && offer && reason.trim() === '')
      return allocationText('allocateWriteoffReasonNeeded');
    if (differentDay && recognizedReason.trim() === '') {
      return allocationText('allocateRecognizedReasonNeeded');
    }
    return null;
  };
  const problem = submitted ? problems() : null;

  const confirm = async () => {
    setSubmitted(true);
    setNotice(null);
    if (problems() !== null || busy) return;
    const request: AllocateRequest = {
      transactionId: line.id,
      targets: targets.map((target) => ({
        type: target.type,
        id: target.id,
        amountCents: amounts[target.id] ?? 0,
        ...(paidInFull && target.id === foreign?.id ? { paidInFull: true } : {}),
      })),
      ...(suggestionId ? { suggestionId } : {}),
      ...(differentDay && recognizedOn
        ? { recognizedOn, recognizedReason: recognizedReason.trim() }
        : {}),
      applyTenDayRule: tenDay,
      note: note.trim() === '' ? null : note.trim(),
    };
    try {
      await allocate.mutateAsync(request);
    } catch (error) {
      setNotice(allocationNotice(error));
      return;
    }
    if (writeoff && offer) {
      const target = targets.find((one) => one.id === offer.targetId);
      try {
        if (target) {
          await closeRest.mutateAsync({
            target: { type: target.type, id: target.id },
            kind: 'writeoff',
            reason: reason.trim(),
            on: line.bookingDate,
          });
        }
        toast({
          tone: 'positive',
          title: allocationText('allocateWriteoffDone', { rest: formatMoney(offer.restCents) }),
        });
      } catch {
        // The allocation is written; only the write-off is missing. Say so, do not roll back.
        toast({ tone: 'info', title: allocationText('allocatePartlyDone') });
      }
    } else {
      toast({ tone: 'positive', title: allocationText('allocateDone') });
    }
    onDone();
  };

  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        busy={busy}
        title={allocationText(targets.length === 1 ? 'allocateTitleOne' : 'allocateTitle')}
        description={allocationText('allocateDescription', {
          amount: formatMoney(Math.abs(line.amountCents)),
          name: line.counterpartyName ?? allocationText('panelNoName'),
          count: targets.length,
          documents: allocationText(
            targets.length === 1 ? 'allocateDocumentOne' : 'allocateDocumentMany',
          ),
        })}
        footer={
          <DialogFooter
            note={
              <span>
                {allocationText('allocateRest')}: <Amount value={rest} sign="none" />
              </span>
            }
            confirm={{
              label: allocationText(
                writeoff && offer ? 'allocateConfirmWriteoff' : 'allocateConfirm',
              ),
              shortcut: '⌘↵',
              loading: busy,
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
          {problem ? <Banner variant="inline" tone="warning" title={problem} /> : null}
          <ul
            className="m-0 flex list-none flex-col gap-3 p-0"
            aria-label={allocationText('allocateColDocument')}
          >
            {targets.map((target) => (
              <li key={target.id} className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex min-w-0 flex-col">
                  <span className="font-semibold">{labelOf(target)}</span>
                  <span className="text-meta text-muted">
                    {target.counterpartyName ?? ''} · {allocationText('allocateColOpen')}{' '}
                    {formatMoney(target.openCents)}
                  </span>
                </div>
                <FormField
                  label={allocationText('allocateAmountLabel', { number: labelOf(target) })}
                >
                  <MoneyInput
                    className="w-field-min"
                    value={amounts[target.id] ?? null}
                    onValueChange={(cents) => {
                      setAmounts((current) => ({ ...current, [target.id]: cents }));
                    }}
                    onUnreadableChange={(value) => {
                      setUnreadable((current) => ({ ...current, [target.id]: value }));
                    }}
                  />
                </FormField>
              </li>
            ))}
          </ul>
          {foreign ? (
            <Checkbox
              checked={paidInFull}
              onCheckedChange={(checked) => {
                setPaidInFull(checked);
                // The payment is the EUR amount: offer what the line holds.
                if (checked) {
                  setAmounts((current) => ({ ...current, [foreign.id]: line.openCents }));
                }
              }}
              label={allocationText('allocatePaidInFull')}
              description={allocationText('allocatePaidInFullHint', {
                original: formatMoney(
                  foreign.original?.amountCents ?? 0,
                  foreign.original?.currency ?? 'EUR',
                ),
              })}
            />
          ) : null}
          {offer ? (
            <Checkbox
              checked={writeoff}
              onCheckedChange={setWriteoff}
              label={allocationText('allocateWriteoffSwitch', {
                rest: formatMoney(offer.restCents),
              })}
              description={allocationText('allocateWriteoffSwitchHint', {
                limit: formatMoney(writeoffLimitCents),
              })}
            />
          ) : null}
          {writeoff && offer ? (
            <FormField label={allocationText('allocateWriteoffReason')}>
              <Input
                value={reason}
                maxLength={500}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              />
            </FormField>
          ) : null}
          {canMoveYear ? (
            <Switch
              layout="between"
              checked={tenDay}
              onCheckedChange={setTenDay}
              label={allocationText('allocateTenDay')}
              description={allocationText('allocateTenDayHint')}
            />
          ) : null}
          <Disclosure title={allocationText('allocateMore')}>
            <div className="flex flex-col gap-3 pb-3">
              <FormField
                label={allocationText('allocateRecognizedOn')}
                hint={allocationText('allocateRecognizedOnHint')}
              >
                <DateInput
                  value={recognizedOn}
                  onValueChange={setRecognizedOn}
                  className="w-field-min"
                />
              </FormField>
              {differentDay ? (
                <FormField label={allocationText('allocateRecognizedReason')}>
                  <Input
                    value={recognizedReason}
                    maxLength={500}
                    onChange={(event) => {
                      setRecognizedReason(event.target.value);
                    }}
                  />
                </FormField>
              ) : null}
              <FormField label={allocationText('allocateNote')}>
                <Input
                  value={note}
                  maxLength={500}
                  onChange={(event) => {
                    setNote(event.target.value);
                  }}
                />
              </FormField>
            </div>
          </Disclosure>
          <span className="sr-only">{formatMoney(sumOf(numeric))}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
