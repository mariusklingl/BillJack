// A module announces where it keeps a sealed secret; the kernel re-seals it after a key change
// (`reseal`, docs/betrieb.md §8). The module names its own table and columns – the command knows
// none. One transaction per secret: the row is locked, the secret opened with the version it was
// sealed with and, when that is older than the current one, sealed anew with the same workspace
// and purpose. The plaintext never leaves this function; nothing is logged.
import { getTableColumns, getTableName, isNotNull, and, eq, asc, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn, AnyPgTable } from 'drizzle-orm/pg-core';
import type { ResealCount, ResealScope, SecretHolder } from '../contract.ts';
import { runtimeOf } from '../ctx/unit-of-work.ts';
import { SecretUnreadableError } from './keyring.ts';

export interface SealedColumnDeclaration {
  /** `<module>.<what>`: `delivery.smtp_password`. */
  readonly name: string;
  /** The purpose the module seals with (`secrets.seal(ctx, purpose, …)`). */
  readonly purpose: string;
  readonly table: AnyPgTable;
  readonly id: AnyPgColumn;
  readonly workspaceId: AnyPgColumn;
  readonly ciphertext: AnyPgColumn;
  readonly keyVersion: AnyPgColumn;
  /**
   * Rows left out, with the reason in a comment at the declaration – e.g. a deleted webhook,
   * whose row the database no longer lets change.
   */
  readonly where?: SQL;
}

type Outcome = 'current' | 'resealed' | 'unreadable' | 'gone';

const NAME = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

function belongsTo(table: AnyPgTable, column: AnyPgColumn, role: string): void {
  if (!Object.values(getTableColumns(table)).includes(column)) {
    throw new Error(`Sealed column: ${role} "${column.name}" is not a column of the table`);
  }
}

/** Declares a sealed secret of a module; list the result in `secrets` of the manifest. */
export function defineSealedColumn(declaration: SealedColumnDeclaration): SecretHolder {
  const { table, id, workspaceId, ciphertext, keyVersion, purpose } = declaration;
  if (!NAME.test(declaration.name)) {
    throw new Error(`Invalid secret holder "${declaration.name}": <module>.<what>`);
  }
  belongsTo(table, id, 'id');
  belongsTo(table, workspaceId, 'workspace');
  belongsTo(table, ciphertext, 'ciphertext');
  belongsTo(table, keyVersion, 'key version');

  const scopeOf = (workspace: string): SQL => {
    const conditions = [eq(workspaceId, workspace), isNotNull(ciphertext)];
    if (declaration.where) conditions.push(declaration.where);
    return and(...conditions) ?? sql`true`;
  };

  async function resealOne(scope: ResealScope, rowId: string): Promise<Outcome> {
    return scope.step(async (ctx) => {
      const [row] = await ctx.db
        .select({ ciphertext, keyVersion })
        .from(table)
        .where(and(scopeOf(ctx.workspaceId), eq(id, rowId)))
        .for('update');
      if (!row || typeof row.ciphertext !== 'string' || typeof row.keyVersion !== 'number') {
        // Removed or changed since the list was read – nothing to do any more.
        return 'gone';
      }
      const keyring = runtimeOf(ctx).keyring;
      const sealed = { ciphertext: row.ciphertext, keyVersion: row.keyVersion };
      let plaintext: string;
      try {
        plaintext = keyring.open(ctx.workspaceId, purpose, sealed);
      } catch (error) {
        if (error instanceof SecretUnreadableError) return 'unreadable';
        throw error;
      }
      if (sealed.keyVersion >= keyring.currentVersion) return 'current';
      if (scope.check) return 'resealed';
      const fresh = keyring.seal(ctx.workspaceId, purpose, plaintext);
      // Only the two columns change; the value stays the same, so nothing else is touched
      // (no `updated_at`, no event – there is nothing a person did).
      await ctx.db.execute(
        sql`update ${table} set ${sql.identifier(ciphertext.name)} = ${fresh.ciphertext},
              ${sql.identifier(keyVersion.name)} = ${fresh.keyVersion}
            where ${id} = ${rowId} and ${workspaceId} = ${ctx.workspaceId}
              and ${keyVersion} = ${sealed.keyVersion}`,
      );
      return 'resealed';
    });
  }

  return Object.freeze({
    name: declaration.name,
    columns: Object.freeze({
      table: getTableName(table),
      ciphertext: ciphertext.name,
      keyVersion: keyVersion.name,
    }),
    reseal: async (scope: ResealScope): Promise<ResealCount> => {
      const rows = await scope.step((ctx) =>
        ctx.db.select({ id }).from(table).where(scopeOf(ctx.workspaceId)).orderBy(asc(id)),
      );
      const counts = { checked: 0, resealed: 0, unreadable: 0 };
      for (const row of rows) {
        if (typeof row.id !== 'string') continue;
        const outcome = await resealOne(scope, row.id);
        if (outcome === 'gone') continue;
        counts.checked += 1;
        if (outcome === 'resealed') counts.resealed += 1;
        if (outcome === 'unreadable') counts.unreadable += 1;
      }
      return counts;
    },
  });
}
