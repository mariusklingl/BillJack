// What other modules may use from offers: sending (delivery, 3.2), the link shown at an invoice,
// and the worklist "Zu erledigen" (offers that expire soon). An offer is no booking record: nothing
// here reaches turnover, EÜR or matching.
import { type FileRef, type Offer, type OfferListItem } from '@billjack/contracts';
import { addDays } from '@billjack/domain';
import { files, type Ctx } from '../../kernel/index.ts';
import { listItemOf } from './list.ts';
import * as repo from './repo.ts';
import { offerOf, requireRow } from './service.ts';

/** The offer (drafts too); `null` if unknown in this workspace. */
export async function getOffer(ctx: Ctx, id: string): Promise<Offer | null> {
  const row = await repo.findRow(ctx, id);
  return row ? offerOf(ctx, row) : null;
}

/** What a mail about an offer needs: the offer and the frozen sender (`null` in a draft). */
export interface OfferForMail {
  readonly offer: Offer;
  readonly issuer: { readonly name: string; readonly owner: string | null } | null;
}

export async function getOfferForMail(ctx: Ctx, id: string): Promise<OfferForMail | null> {
  const row = await repo.findRow(ctx, id);
  if (!row) return null;
  const offer = await offerOf(ctx, row);
  return {
    offer,
    issuer: offer.issuer ? { name: offer.issuer.name, owner: offer.issuer.owner } : null,
  };
}

/** The stored PDF of a finalized offer – for sending; `null` for a draft or an unknown offer. */
export async function getOfferPdf(
  ctx: Ctx,
  id: string,
): Promise<{ ref: FileRef; bytes: Uint8Array } | null> {
  const row = await repo.findRow(ctx, id);
  if (!row || row.finalizedAt === null || row.pdfFileId === null) return null;
  return files.read(ctx, row.pdfFileId);
}

/** Marks the first sending of a finalized offer; later calls change nothing. */
export async function markOfferSent(ctx: Ctx, id: string, at: Date): Promise<void> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt === null || row.sentAt !== null) return;
  await repo.updateOffer(ctx, id, { sentAt: at });
}

/** The offer an invoice was created from ("In Rechnung umwandeln"), if any. */
export async function getOfferOfInvoice(ctx: Ctx, invoiceId: string): Promise<Offer | null> {
  const row = await repo.findByInvoice(ctx, invoiceId);
  return row ? offerOf(ctx, row) : null;
}

/**
 * For the worklist: open offers whose last valid day is today or within the next `days` days
 * (default 7), earliest first. Expired offers are not listed – they are shown in the list's tab.
 */
export async function listExpiringOffers(ctx: Ctx, days = 7): Promise<OfferListItem[]> {
  const today = ctx.clock.today();
  const rows = await repo.expiringRows(ctx, today, addDays(today, Math.max(0, days)));
  return rows.map((row) => listItemOf(row, today));
}
