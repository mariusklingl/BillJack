// Errors of the migration module: stable codes from `MIGRATION_ERROR_CODES` (contracts). The
// shape of every `details` is a schema in the contract and pinned by an integration test.
import type { MIGRATION_FILE_PROBLEMS, NumberSequenceType } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

export const fileUnreadable = (reason: (typeof MIGRATION_FILE_PROBLEMS)[number]): AppError =>
  new AppError(422, 'MIGRATION_FILE_UNREADABLE', 'The file cannot be read', { reason });

export const mappingInvalid = (fields: readonly string[]): AppError =>
  new AppError(422, 'MIGRATION_MAPPING_INVALID', 'The mapping is incomplete', {
    fields: [...fields],
  });

export const sequenceInUse = (type: NumberSequenceType): AppError =>
  new AppError(409, 'MIGRATION_SEQUENCE_IN_USE', 'A number of this range was handed out already', {
    rule: 'R-NUM-05',
    type,
  });
