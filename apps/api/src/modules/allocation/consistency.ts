// The nightly consistency check: the open amounts kept by banking, invoices and receipts must
// follow from the allocations. A deviation is reported (event `allocation.inconsistency_found`,
// with an audit entry; the job returns the count) and NEVER corrected silently – a person has to look.
// CONTRACT-GAP: the brief asks for a security event; `recordSecurityEvent` is not exported by the
// kernel (`kernel/index.ts`), so the module's own event carries the finding.
import { allocationEvents } from '@billjack/contracts';
import { z } from 'zod';
import type { Ctx, WorkspaceJob } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import * as repo from './repo.ts';

export interface Inconsistency {
  readonly entityType: 'transaction' | 'invoice' | 'receipt';
  readonly entityId: string;
  readonly storedOpenCents: number;
  readonly expectedOpenCents: number;
}

/** Compares and returns every deviation – reading only (the year-end check of 4.2 uses it). */
export async function findInconsistencies(ctx: Ctx): Promise<Inconsistency[]> {
  const found: Inconsistency[] = [];

  for (const { id, sumCents } of await repo.allocatedSums(ctx, 'transaction')) {
    const line = await banking.getTransaction(ctx, id);
    if (!line) continue;
    const expected = Math.abs(line.amountCents) - Math.abs(sumCents);
    if (line.openCents !== expected) {
      found.push({
        entityType: 'transaction',
        entityId: id,
        storedOpenCents: line.openCents,
        expectedOpenCents: expected,
      });
    }
  }

  for (const { id, sumCents } of await repo.allocatedSums(ctx, 'invoice')) {
    const invoice = await invoices.getInvoice(ctx, id);
    // Corrections (3.3) also lower the open amount and turn a rest into a refund; there only the
    // bound "open ≤ gross − allocated" is certain. Corrections themselves are not compared.
    if (!invoice || invoice.kind !== 'invoice') continue;
    const corrected = (await invoices.listCorrectionsOf(ctx, id)).some(
      (correction) => correction.finalizedAt !== null,
    );
    const expected = invoice.grossCents - sumCents;
    const deviates = corrected
      ? invoice.openCents < 0 || invoice.openCents > expected
      : invoice.openCents !== expected;
    if (deviates) {
      found.push({
        entityType: 'invoice',
        entityId: id,
        storedOpenCents: invoice.openCents,
        expectedOpenCents: expected,
      });
    }
  }

  for (const { id, sumCents } of await repo.allocatedSums(ctx, 'receipt')) {
    const receipt = await receipts.getReceipt(ctx, id);
    if (!receipt || receipt.cancelledAt !== null) continue;
    // R-BEL-05: a receipt in foreign currency confirmed as paid has nothing open, whatever its
    // payments come to; otherwise open is what the estimate leaves, never below 0.
    const expected =
      receipt.exchangeRateSource === 'payment'
        ? 0
        : receipt.original !== null
          ? Math.max(0, receipt.grossCents - Math.abs(sumCents))
          : receipt.grossCents - Math.abs(sumCents);
    if (receipt.openCents !== expected) {
      found.push({
        entityType: 'receipt',
        entityId: id,
        storedOpenCents: receipt.openCents,
        expectedOpenCents: expected,
      });
    }
  }

  return found;
}

/** Compares, reports and returns every deviation. Changes no amount. */
export async function checkConsistency(ctx: Ctx): Promise<Inconsistency[]> {
  const found = await findInconsistencies(ctx);
  for (const finding of found) {
    await ctx.emit(allocationEvents.InconsistencyFound, finding, {
      entity: { type: finding.entityType, id: finding.entityId },
      summary: 'Offener Betrag weicht von den Zuordnungen ab',
    });
  }
  return found;
}

export const consistencyJob: WorkspaceJob<Record<string, never>> = {
  name: 'allocation.consistency_check',
  scope: 'workspace',
  schema: z.record(z.string(), z.never()),
  cron: '30 3 * * *',
  handle: async (ctx) => {
    await checkConsistency(ctx);
  },
};
