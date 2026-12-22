// Start values of the number ranges (MIG-05, R-NUM-05): a person moving from another program
// sets where BillJack's own numbers begin. That works only while BillJack has not handed out a
// number of that range – afterwards the range is fixed (R-NUM-01/04). The kernel does the
// writing, the audit entry and the check that a used range is only ever raised (R-NUM-04).
import {
  MIGRATION_SEQUENCE_TYPES,
  type MigrationSequenceType,
  type StartNumberState,
} from '@billjack/contracts';
import { numbering, type Ctx } from '../../kernel/index.ts';
import { hasNumberedProducts } from '../catalog/public.ts';
import { hasNumberedContacts } from '../contacts/public.ts';
import { hasIssuedNumbers } from '../invoices/public.ts';
import { sequenceInUse } from './errors.ts';

/** Whether a number of the range exists: contacts and products by their number, invoices by BillJack's own. */
async function numberHandedOut(ctx: Ctx, type: MigrationSequenceType): Promise<boolean> {
  switch (type) {
    case 'invoice':
    case 'correction':
      return hasIssuedNumbers(ctx, type);
    case 'contact':
      return hasNumberedContacts(ctx);
    case 'product':
      return hasNumberedProducts(ctx);
  }
}

export async function startNumberStates(ctx: Ctx): Promise<StartNumberState[]> {
  const states: StartNumberState[] = [];
  for (const type of MIGRATION_SEQUENCE_TYPES) {
    const current = await numbering.get(ctx, type);
    states.push({
      type,
      format: current.format,
      nextValue: current.nextValue,
      settable: !(await numberHandedOut(ctx, type)),
    });
  }
  return states;
}

/** R-NUM-05: the start value, only while no number of the range is assigned (else 409). */
export async function setStartNumber(
  ctx: Ctx,
  type: MigrationSequenceType,
  nextValue: number,
): Promise<StartNumberState> {
  if (await numberHandedOut(ctx, type)) throw sequenceInUse(type);
  // The kernel sets it under its row lock – also below the default, while the range itself has
  // handed out no number; afterwards it refuses a lower value (R-NUM-04).
  await numbering.setStart(ctx, type, nextValue);
  const after = await numbering.get(ctx, type);
  return { type, format: after.format, nextValue: after.nextValue, settable: true };
}
