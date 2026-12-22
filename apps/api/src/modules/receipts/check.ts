// The check before finalizing (`GET /receipts/:id/check`, and again inside finalizing): gathers
// what `checkReceipt` of `packages/domain` needs. Reads only.
import type { ReceiptCheck, ReceiptCheckFinding } from '@billjack/contracts';
import { checkReceipt, type ReceiptCheckCategory } from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import { finalizedError } from './errors.ts';
import * as repo from './repo.ts';
import { contentOf, duplicatesOf, loadCategories, requireRow } from './service.ts';

export interface CheckResult extends ReceiptCheck {
  readonly content: ReturnType<typeof contentOf>;
}

/** Everything the check finds about a draft, with what finalizing reuses. */
export async function runCheck(
  ctx: Ctx,
  row: repo.ReceiptRow,
  items: readonly repo.ItemRow[],
): Promise<CheckResult> {
  const content = contentOf(row, items);
  const loaded = await loadCategories(
    ctx,
    content.items.map((item) => item.categoryId),
  );
  const categories = new Map<string, ReceiptCheckCategory>(
    [...loaded].map(([id, category]) => [
      id,
      {
        direction: category.direction,
        group: category.group,
        archived: category.archivedAt !== null,
        requiredDetails: category.requiredDetails,
      },
    ]),
  );
  const duplicates = await duplicatesOf(ctx, row);
  const findings: ReceiptCheckFinding[] = checkReceipt({
    content,
    categories,
    hasFile: row.fileId !== null,
    today: ctx.clock.today(),
    duplicates,
  });
  return {
    ready: findings.every((finding) => finding.severity !== 'blocker'),
    findings,
    duplicates,
    content,
  };
}

/** `GET /receipts/:id/check` – a draft only. */
export async function checkDraft(ctx: Ctx, id: string): Promise<ReceiptCheck> {
  const row = await requireRow(ctx, id);
  if (row.finalizedAt !== null) throw finalizedError();
  const { ready, findings, duplicates } = await runCheck(ctx, row, await repo.loadItems(ctx, id));
  return { ready, findings, duplicates };
}
