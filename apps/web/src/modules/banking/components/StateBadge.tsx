// The state of a movement as the one fixed badge of the product (symbol + word, never colour only).
import type { TransactionState } from '@billjack/contracts';
import { StatusBadge, type Status } from '../../../ui/index.ts';

const STATUS = {
  open: 'open',
  partial: 'partiallyAssigned',
  allocated: 'assigned',
  ignored: 'ignored',
} as const satisfies Record<TransactionState, Status>;

export function StateBadge({ state }: { state: TransactionState }) {
  return <StatusBadge status={STATUS[state]} variant="plain" />;
}
