import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import {
  importProfileSchema,
  paymentAccountKindSchema,
  transactionStateSchema,
} from '../banking.ts';
import { defineEvent } from './define.ts';

// Events of the banking module. Payloads carry ids and key figures, never IBANs or references.

export const PaymentAccountCreated = defineEvent(
  'bank.account_created',
  1,
  z.object({ accountId: idSchema, kind: paymentAccountKindSchema }),
);

export const PaymentAccountUpdated = defineEvent(
  'bank.account_updated',
  1,
  z.object({ accountId: idSchema, fields: z.array(z.string()) }),
);

export const PaymentAccountArchived = defineEvent(
  'bank.account_archived',
  1,
  z.object({ accountId: idSchema }),
);

export const PaymentAccountUnarchived = defineEvent(
  'bank.account_unarchived',
  1,
  z.object({ accountId: idSchema }),
);

/**
 * A bank file was taken over (R-BANK-03). Matching and suggestions listen to this. `profile` was
 * added with the CAMT import (optional, so older payloads stay valid).
 */
export const BankImported = defineEvent(
  'bank.imported',
  1,
  z.object({
    importId: idSchema,
    accountId: idSchema,
    rowsNew: z.number().int().min(0),
    rowsDuplicate: z.number().int().min(0),
    rowsInvalid: z.number().int().min(0),
    from: dateSchema.nullable(),
    to: dateSchema.nullable(),
    profile: importProfileSchema.optional(),
  }),
);

/** A movement was entered by hand (BNK-06). */
export const TransactionRecorded = defineEvent(
  'bank.transaction_recorded',
  1,
  z.object({
    transactionId: idSchema,
    accountId: idSchema,
    bookingDate: dateSchema,
    amountCents: centsSchema,
  }),
);

/** Ignored, taken back, or changed by an allocation. */
export const TransactionStateChanged = defineEvent(
  'bank.transaction_state_changed',
  1,
  z.object({
    transactionId: idSchema,
    state: transactionStateSchema,
    openCents: centsSchema,
  }),
);

/** The note of a transaction was written, changed or removed. The text is not in the event. */
export const TransactionNoteChanged = defineEvent(
  'bank.transaction_note_changed',
  1,
  z.object({ transactionId: idSchema, hasNote: z.boolean() }),
);

/**
 * A column mapping was stored for an account (`custom_csv`). A changed mapping
 * is a new one; the old one stays as it was.
 */
export const ImportMappingCreated = defineEvent(
  'bank.import_mapping_created',
  1,
  z.object({ accountId: idSchema, mappingId: idSchema }),
);

/**
 * A stretch of days was confirmed as "no movements" (R-BANK-07). Ids and days
 * only.
 */
export const CoverageConfirmed = defineEvent(
  'bank.coverage_confirmed',
  1,
  z.object({ confirmationId: idSchema, accountId: idSchema, from: dateSchema, to: dateSchema }),
);

/** A confirmation was taken back: the id is the one of the withdrawal row. */
export const CoverageWithdrawn = defineEvent(
  'bank.coverage_withdrawn',
  1,
  z.object({
    confirmationId: idSchema,
    withdrawsId: idSchema,
    accountId: idSchema,
    from: dateSchema,
    to: dateSchema,
  }),
);
