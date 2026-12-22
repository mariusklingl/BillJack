// Payment accounts (BNK-01): the two built-in accounts, bank accounts and their balance (R-BANK-06).
// Every change emits one event in the same transaction; the IBAN never appears in an event or in
// the audit log.
import {
  bankingEvents,
  type CreatePaymentAccountRequest,
  type PaymentAccount,
  type UpdatePaymentAccountRequest,
} from '@billjack/contracts';
import { accountBalance, bankBalanceDifference, lowestDailyBalance } from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import { bankError, invalidField, isUniqueViolation } from './errors.ts';
import * as repo from './repo.ts';

/** Creates „Barkasse“ and „Privat bezahlt“ when they are missing (idempotent, concurrency-safe). */
export async function ensureSystemAccounts(ctx: Ctx): Promise<void> {
  const created = await repo.insertMissingSystemAccounts(ctx);
  for (const account of created) {
    await ctx.emit(
      bankingEvents.PaymentAccountCreated,
      { accountId: account.id, kind: account.kind },
      {
        entity: { type: 'payment_account', id: account.id },
        summary: `Konto „${account.name}“ angelegt`,
      },
    );
  }
}

export function toAccount(
  row: repo.AccountRow,
  stats: repo.AccountStats | undefined,
  lastImportAt: Date | null,
): PaymentAccount {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    systemKey: row.systemKey,
    currency: 'EUR',
    iban: row.iban,
    importProfile: row.importProfile,
    openingBalanceCents: row.openingBalanceCents,
    openingDate: row.openingDate,
    bankBalanceCents: row.bankBalanceCents,
    bankBalanceDate: row.bankBalanceDate,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    balanceCents: accountBalance(row.openingBalanceCents, [stats?.sumCents ?? 0]),
    bankBalanceDifferenceCents:
      row.bankBalanceCents === null
        ? null
        : bankBalanceDifference(
            row.bankBalanceCents,
            row.openingBalanceCents,
            stats?.sumUntilBankDateCents ?? 0,
          ),
    transactionCount: stats?.count ?? 0,
    openCount: stats?.openCount ?? 0,
    lastImportAt: lastImportAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function present(ctx: Ctx, rows: readonly repo.AccountRow[]): Promise<PaymentAccount[]> {
  const stats = await repo.accountStats(
    ctx,
    rows.map((row) => row.id),
  );
  const imports = await repo.lastImportDates(ctx);
  return rows.map((row) => toAccount(row, stats.get(row.id), imports.get(row.id) ?? null));
}

/**
 * `GET /accounts` and `public.listPaymentAccounts`.
 * The built-in accounts come with the workspace (`workspace.created`). A workspace older than
 * that handler, or a call that overtakes it, still gets them here – but only from someone who
 * may write: a member who only reads never causes a change, not even this one.
 */
export async function listAccounts(
  ctx: Ctx,
  options: { includeArchived: boolean },
): Promise<{ accounts: PaymentAccount[]; totalBalanceCents: number }> {
  if (ctx.can('write')) await ensureSystemAccounts(ctx);
  const rows = await repo.listAccountRows(ctx, options.includeArchived);
  const accounts = await present(ctx, rows);
  return {
    accounts,
    totalBalanceCents: accountBalance(
      0,
      accounts.map((account) => account.balanceCents),
    ),
  };
}

/**
 * The accounts as they are (archived ones only on request), without creating the built-in ones – for readers that must
 * not write (the overview). Same order and numbers as `listAccounts`.
 */
export async function listAccountsReadOnly(
  ctx: Ctx,
  options: { includeArchived?: boolean } = {},
): Promise<PaymentAccount[]> {
  return present(ctx, await repo.listAccountRows(ctx, options.includeArchived ?? false));
}

export async function requireAccount(ctx: Ctx, id: string): Promise<PaymentAccount> {
  const row = await repo.findAccount(ctx, id);
  if (!row) throw notFound('Account');
  const [account] = await present(ctx, [row]);
  if (!account) throw notFound('Account');
  return account;
}

export async function createAccount(
  ctx: Ctx,
  input: CreatePaymentAccountRequest,
): Promise<PaymentAccount> {
  await ensureSystemAccounts(ctx);
  if (await repo.accountNameTaken(ctx, input.name, null)) {
    throw bankError(409, 'BANK_ACCOUNT_NAME_TAKEN', 'This account name is already used');
  }
  let id: string;
  try {
    id = await repo.insertAccount(ctx, {
      name: input.name,
      kind: input.kind,
      iban: input.iban,
      importProfile: input.importProfile,
      openingBalanceCents: input.openingBalanceCents,
      openingDate: input.openingDate,
      bankBalanceCents: input.bankBalanceCents,
      bankBalanceDate: input.bankBalanceDate,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw bankError(409, 'BANK_ACCOUNT_NAME_TAKEN', 'This account name is already used');
    }
    throw error;
  }
  await ctx.emit(
    bankingEvents.PaymentAccountCreated,
    { accountId: id, kind: input.kind },
    { entity: { type: 'payment_account', id }, summary: `Konto „${input.name}“ angelegt` },
  );
  return requireAccount(ctx, id);
}

const CHANGEABLE = [
  'name',
  'iban',
  'importProfile',
  'openingBalanceCents',
  'openingDate',
  'bankBalanceCents',
  'bankBalanceDate',
] as const;

export async function updateAccount(
  ctx: Ctx,
  id: string,
  patch: UpdatePaymentAccountRequest,
): Promise<PaymentAccount> {
  const before = await repo.findAccount(ctx, id, { lock: true });
  if (!before) throw notFound('Account');
  if (before.archivedAt !== null) {
    throw bankError(409, 'BANK_ACCOUNT_ARCHIVED', 'The account is archived');
  }
  const next = { ...before, ...patch };

  if (before.kind === 'bank') {
    if (next.iban === null) throw invalidField('iban', 'A bank account needs an IBAN');
    if (next.importProfile === null)
      throw invalidField('importProfile', 'Choose an import profile');
  } else {
    if (next.iban !== null) throw invalidField('iban', 'This account has no IBAN');
    if (next.importProfile !== null) {
      throw invalidField('importProfile', 'This account has no import profile');
    }
  }
  if ((next.bankBalanceCents === null) !== (next.bankBalanceDate === null)) {
    throw invalidField('bankBalanceDate', 'Bank balance and its date belong together');
  }

  const changed = CHANGEABLE.filter((field) => field in patch && patch[field] !== before[field]);
  if (changed.length === 0) return requireAccount(ctx, id);

  if (changed.includes('iban') && (await repo.hasTransactions(ctx, id))) {
    throw bankError(
      409,
      'BANK_ACCOUNT_IBAN_LOCKED',
      'The IBAN cannot change once the account has transactions',
    );
  }
  if (changed.includes('name') && (await repo.accountNameTaken(ctx, next.name, id))) {
    throw bankError(409, 'BANK_ACCOUNT_NAME_TAKEN', 'This account name is already used');
  }
  if (before.kind === 'cash' && changed.includes('openingBalanceCents')) {
    const balance = lowestDailyBalance(
      next.openingBalanceCents,
      await repo.accountDailySums(ctx, id),
    );
    if (balance < 0) {
      throw bankError(409, 'BANK_CASH_BALANCE_NEGATIVE', 'The cash box cannot go below 0');
    }
  }

  try {
    await repo.updateAccount(ctx, id, {
      name: next.name,
      iban: next.iban,
      importProfile: next.importProfile,
      openingBalanceCents: next.openingBalanceCents,
      openingDate: next.openingDate,
      bankBalanceCents: next.bankBalanceCents,
      bankBalanceDate: next.bankBalanceDate,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw bankError(409, 'BANK_ACCOUNT_NAME_TAKEN', 'This account name is already used');
    }
    throw error;
  }

  const diff: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of changed) {
    diff[field] =
      field === 'iban' ? { from: null, to: 'geändert' } : { from: before[field], to: next[field] };
  }
  await ctx.emit(
    bankingEvents.PaymentAccountUpdated,
    { accountId: id, fields: [...changed] },
    {
      entity: { type: 'payment_account', id },
      summary: `Konto „${next.name}“ geändert`,
      diff,
    },
  );
  return requireAccount(ctx, id);
}

export async function archiveAccount(ctx: Ctx, id: string): Promise<PaymentAccount> {
  const row = await repo.findAccount(ctx, id, { lock: true });
  if (!row) throw notFound('Account');
  if (row.archivedAt !== null) return requireAccount(ctx, id);
  if (row.systemKey !== null) {
    throw bankError(409, 'BANK_ACCOUNT_NOT_ARCHIVABLE', 'A built-in account cannot be archived');
  }
  const stats = (await repo.accountStats(ctx, [id])).get(id);
  if ((stats?.openCount ?? 0) > 0) {
    throw bankError(409, 'BANK_ACCOUNT_NOT_ARCHIVABLE', 'The account still has open transactions', {
      openCount: stats?.openCount ?? 0,
    });
  }
  await repo.updateAccount(ctx, id, { archivedAt: ctx.clock.now() });
  await ctx.emit(
    bankingEvents.PaymentAccountArchived,
    { accountId: id },
    { entity: { type: 'payment_account', id }, summary: `Konto „${row.name}“ archiviert` },
  );
  return requireAccount(ctx, id);
}

export async function unarchiveAccount(ctx: Ctx, id: string): Promise<PaymentAccount> {
  const row = await repo.findAccount(ctx, id, { lock: true });
  if (!row) throw notFound('Account');
  if (row.archivedAt === null) return requireAccount(ctx, id);
  await repo.updateAccount(ctx, id, { archivedAt: null });
  await ctx.emit(
    bankingEvents.PaymentAccountUnarchived,
    { accountId: id },
    { entity: { type: 'payment_account', id }, summary: `Konto „${row.name}“ wiederhergestellt` },
  );
  return requireAccount(ctx, id);
}
