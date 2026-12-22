// Number ranges (SET-04, R-NUM-03/04). The kernel owns the table and enforces the rules; this
// module offers the screen: a list with a preview, and a change that is written to the log.
import {
  NUMBER_SEQUENCE_TYPES,
  type NumberSequence,
  type updateNumberSequenceRequestSchema,
} from '@billjack/contracts';
import { formatNumber, validateNumberFormat } from '@billjack/domain';
import type { z } from 'zod';
import { AppError, numbering, type Ctx, type NumberSequenceType } from '../../../kernel/index.ts';
import { recordChanges, type FieldChange } from '../changes/record.ts';

type ChangeInput = z.output<typeof updateNumberSequenceRequestSchema>;

async function describe(ctx: Ctx, type: NumberSequenceType): Promise<NumberSequence> {
  // Until the workspace changes a range, the kernel answers with the default.
  const current = await numbering.get(ctx, type);
  return {
    type,
    format: current.format,
    nextValue: current.nextValue,
    preview: formatNumber(current.format, current.nextValue, ctx.clock.today()),
    updatedAt: null,
  };
}

export async function listNumberSequences(ctx: Ctx): Promise<{ items: NumberSequence[] }> {
  const items: NumberSequence[] = [];
  for (const type of NUMBER_SEQUENCE_TYPES) items.push(await describe(ctx, type));
  return { items };
}

export async function changeNumberSequence(
  ctx: Ctx,
  type: NumberSequenceType,
  input: ChangeInput,
): Promise<NumberSequence> {
  // R-NUM-03 first, so the message sits at the field.
  const problem = validateNumberFormat(input.format);
  if (problem) {
    throw new AppError(422, 'NUMBER_FORMAT_INVALID', 'Invalid number format', {
      rule: 'R-NUM-03',
      issues: [{ path: 'format', message: problem }],
    });
  }
  const before = await numbering.get(ctx, type);
  if (input.nextValue < before.nextValue) {
    throw new AppError(
      422,
      'NUMBER_SEQUENCE_NOT_INCREASING',
      'The next number can only be raised',
      { rule: 'R-NUM-04', issues: [{ path: 'nextValue', message: 'Can only be raised' }] },
    );
  }
  // The kernel checks both rules again under the row lock, emits `numbering.sequence_changed`
  // (and thereby the audit entry) and does nothing when nothing changed.
  await numbering.change(ctx, type, input);
  const changes: FieldChange[] = [
    { field: `${type}.format`, oldValue: before.format, newValue: input.format },
    {
      field: `${type}.nextValue`,
      oldValue: String(before.nextValue),
      newValue: String(input.nextValue),
    },
  ];
  await recordChanges(ctx, 'numbering', changes);
  return describe(ctx, type);
}
