// docs/security.md §5 (key change): every column that holds a sealed secret – named
// `*_enc` with its `*key_version` – is announced by its module (`secrets` in the manifest), so the
// command `reseal` reaches it. A new module with a sealed secret fails this test until it does.
import { schema } from '@billjack/db';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { sealedSecretHolders } from './modules/index.ts';

const tables = (Object.values(schema) as unknown[]).filter((value): value is PgTable =>
  is(value, PgTable),
);

const columnsLike = (pattern: RegExp): string[] =>
  tables
    .flatMap((table) =>
      Object.values(getTableColumns(table))
        .filter((column) => pattern.test(column.name))
        .map((column) => `${getTableName(table)}.${column.name}`),
    )
    .sort();

describe('every sealed secret is announced for re-sealing', () => {
  const holders = sealedSecretHolders();
  const announced = (part: 'ciphertext' | 'keyVersion') =>
    holders.map((holder) => `${holder.columns.table}.${holder.columns[part]}`).sort();

  it('covers every *_enc column of the schema', () => {
    expect(columnsLike(/_enc$/)).toEqual(announced('ciphertext'));
  });

  it('covers every *key_version column of the schema', () => {
    expect(columnsLike(/key_version$/)).toEqual(announced('keyVersion'));
  });

  it('finds the secrets known today', () => {
    expect(holders.map((holder) => holder.name).sort()).toEqual([
      'ai.api_key',
      'api-access.webhook_secret',
      'delivery.imap_password',
      'delivery.smtp_password',
    ]);
  });
});
