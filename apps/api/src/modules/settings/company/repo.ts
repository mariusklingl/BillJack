// Database access of the company profile and bank details. Every query filters by workspace.
import { schema } from '@billjack/db';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Ctx } from '../../../kernel/index.ts';

export type ProfileRow = typeof schema.companyProfile.$inferSelect;
export type BankDetailRow = typeof schema.companyBankDetails.$inferSelect;
export type ProfileValues = Omit<
  ProfileRow,
  'workspaceId' | 'createdAt' | 'updatedAt' | 'logoFileId'
>;
export type BankDetailValues = Pick<
  BankDetailRow,
  'bankName' | 'iban' | 'bic' | 'holder' | 'showOnDocuments'
>;

export async function findProfile(ctx: Ctx): Promise<ProfileRow | null> {
  const table = schema.companyProfile;
  const [row] = await ctx.db.select().from(table).where(eq(table.workspaceId, ctx.workspaceId));
  return row ?? null;
}

export async function saveProfile(ctx: Ctx, values: ProfileValues): Promise<void> {
  const table = schema.companyProfile;
  await ctx.db
    .insert(table)
    .values({ ...values, workspaceId: ctx.workspaceId })
    .onConflictDoUpdate({
      target: table.workspaceId,
      set: { ...values, updatedAt: ctx.clock.now() },
    });
}

export async function saveLogo(ctx: Ctx, logoFileId: string | null): Promise<void> {
  const table = schema.companyProfile;
  await ctx.db
    .insert(table)
    .values({ workspaceId: ctx.workspaceId, logoFileId })
    .onConflictDoUpdate({
      target: table.workspaceId,
      set: { logoFileId, updatedAt: ctx.clock.now() },
    });
}

/** The label of a unit of this workspace; `null` when there is no such unit. */
export async function findUnitLabel(ctx: Ctx, unitId: string): Promise<string | null> {
  const table = schema.units;
  const [row] = await ctx.db
    .select({ label: table.label })
    .from(table)
    .where(and(eq(table.id, unitId), eq(table.workspaceId, ctx.workspaceId)));
  return row?.label ?? null;
}

export async function listBankDetails(ctx: Ctx): Promise<BankDetailRow[]> {
  const table = schema.companyBankDetails;
  return ctx.db
    .select()
    .from(table)
    .where(eq(table.workspaceId, ctx.workspaceId))
    .orderBy(asc(table.createdAt), asc(table.id));
}

export async function findBankDetail(ctx: Ctx, id: string): Promise<BankDetailRow | null> {
  const table = schema.companyBankDetails;
  const [row] = await ctx.db
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
  return row ?? null;
}

/** Only one account may carry the mark; the others lose it (call inside the same transaction). */
export async function clearShowOnDocuments(
  ctx: Ctx,
  exceptId: string | null,
): Promise<BankDetailRow[]> {
  const table = schema.companyBankDetails;
  const conditions = [eq(table.workspaceId, ctx.workspaceId), eq(table.showOnDocuments, true)];
  if (exceptId) conditions.push(ne(table.id, exceptId));
  return ctx.db
    .update(table)
    .set({ showOnDocuments: false, updatedAt: ctx.clock.now() })
    .where(and(...conditions))
    .returning();
}

export async function insertBankDetail(ctx: Ctx, values: BankDetailValues): Promise<BankDetailRow> {
  const [row] = await ctx.db
    .insert(schema.companyBankDetails)
    .values({ ...values, workspaceId: ctx.workspaceId })
    .returning();
  if (!row) throw new Error('bank detail insert returned no row');
  return row;
}

export async function updateBankDetail(
  ctx: Ctx,
  id: string,
  values: BankDetailValues,
): Promise<void> {
  const table = schema.companyBankDetails;
  await ctx.db
    .update(table)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
}

export async function deleteBankDetail(ctx: Ctx, id: string): Promise<void> {
  const table = schema.companyBankDetails;
  await ctx.db.delete(table).where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
}

/** Metadata of a stored file of this workspace (never the storage key). */
export async function findFileRef(ctx: Ctx, fileId: string) {
  const table = schema.files;
  const [row] = await ctx.db
    .select({
      id: table.id,
      name: table.originalName,
      mime: table.mime,
      sizeBytes: table.sizeBytes,
      sha256: table.sha256,
      createdAt: table.createdAt,
    })
    .from(table)
    .where(and(eq(table.id, fileId), eq(table.workspaceId, ctx.workspaceId)));
  return row ? { ...row, createdAt: row.createdAt.toISOString() } : null;
}
