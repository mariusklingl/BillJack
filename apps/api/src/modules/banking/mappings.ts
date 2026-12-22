// Column mappings of `custom_csv` accounts (BNK-08, R-BANK-01). A mapping is
// stored only when the user confirms it, and only after the whole file it was made from has been
// read with it: a mapping that cannot read its own file is never kept. Mappings are append-only;
// the newest one is valid, and each import remembers the one it was read with.
//
// The file is data: nothing of its content reaches a log, an event or the audit log.
import { bankingEvents, type BankCsvMapping, type BankImportMapping } from '@billjack/contracts';
import { notFound, type Ctx } from '../../kernel/index.ts';
import { bankError } from './errors.ts';
import {
  assertSize,
  headerSignatureOf,
  readCustomCsv,
  storedHeader,
  storedMappingOf,
  type Upload,
} from './imports.ts';
import * as repo from './repo.ts';

function toMapping(detail: repo.MappingDetailRow): BankImportMapping {
  const stored = storedMappingOf(detail.row);
  return {
    id: detail.row.id,
    accountId: detail.row.accountId,
    mapping: stored.mapping,
    header: [...stored.header],
    validFrom: detail.row.validFrom.toISOString(),
    createdByName: detail.createdByName,
  };
}

/** `GET /accounts/:id/import-mapping` – the valid mapping, `null` while there is none. */
export async function getImportMapping(
  ctx: Ctx,
  accountId: string,
): Promise<{ mapping: BankImportMapping | null }> {
  const account = await repo.findAccount(ctx, accountId);
  if (!account) throw notFound('Account');
  const current = await repo.findCurrentMapping(ctx, accountId);
  return { mapping: current ? toMapping(current) : null };
}

/** `POST /accounts/:id/import-mapping` – reads the whole file with the mapping, then appends it. */
export async function saveImportMapping(
  ctx: Ctx,
  accountId: string,
  mapping: BankCsvMapping,
  upload: Upload,
): Promise<BankImportMapping> {
  assertSize(upload.bytes.length);
  // Locked like an import: a mapping and an import of the same account never interleave.
  const account = await repo.findAccount(ctx, accountId, { lock: true });
  if (!account) throw notFound('Account');
  if (account.archivedAt !== null) {
    throw bankError(409, 'BANK_ACCOUNT_ARCHIVED', 'The account is archived');
  }
  if (account.kind !== 'bank' || account.importProfile !== 'custom_csv') {
    throw bankError(
      409,
      'BANK_ACCOUNT_NOT_IMPORTABLE',
      'Only an account with the format "CSV with own mapping" takes a mapping',
    );
  }
  const read = readCustomCsv(mapping, upload.bytes, null);
  const id = await repo.insertMapping(ctx, {
    accountId: account.id,
    mapping,
    header: storedHeader(read.header),
    headerSignature: headerSignatureOf(read.header),
    validFrom: ctx.clock.now(),
  });
  await ctx.emit(
    bankingEvents.ImportMappingCreated,
    { accountId: account.id, mappingId: id },
    {
      entity: { type: 'payment_account', id: account.id },
      summary: `Spaltenzuordnung für „${account.name}“ festgelegt`,
    },
  );
  const stored = await repo.findMapping(ctx, id);
  if (!stored) throw new Error('Mapping was not found after it was stored');
  return toMapping(stored);
}
