// "In Rechnung umwandeln": an accepted offer becomes exactly one invoice draft,
// created by the invoices module (`createDraft` of its public.ts) – this module never writes into
// the tables of invoices. The offer row is locked, so two clicks at once give one draft; asked
// again, the same draft is returned. When that draft was discarded, a new one may be created.
import { offerEvents, type ConvertOfferResponse } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { createDraft, defaultFooterFor, getInvoice } from '../invoices/public.ts';
import { getDefaultPaymentTermDays, getTextTemplate } from '../settings/public.ts';
import * as repo from './repo.ts';
import { contentOf, offerOf, requireOffer, requireRow, statusConflict } from './service.ts';

/** `POST /offers/:id/convert` */
export async function convertOffer(ctx: Ctx, id: string): Promise<ConvertOfferResponse> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.status !== 'accepted') throw statusConflict(row.status);
  if (row.invoiceId !== null && (await getInvoice(ctx, row.invoiceId))) {
    return { offer: await offerOf(ctx, row), invoiceId: row.invoiceId, created: false };
  }

  const content = contentOf(row, await repo.loadItems(ctx, id));
  const contact = content.contactId ? await getBillingRecipient(ctx, content.contactId) : null;
  const header = await getTextTemplate(ctx, 'invoice_header');
  // The recipient and items as offered (the frozen copy of the finalized offer); dates, payment
  // term and texts as for every new invoice – the offer's own sentences ("Gern biete ich …") do
  // not fit an invoice.
  const invoice = await createDraft(
    ctx,
    {
      contactId: content.contactId,
      recipient: content.recipient,
      placeOfSupply: content.placeOfSupply,
      invoiceDate: ctx.clock.today(),
      serviceDate: null,
      servicePeriodStart: null,
      servicePeriodEnd: null,
      paymentTermDays: contact?.paymentTermDays ?? (await getDefaultPaymentTermDays(ctx)),
      reference: content.reference,
      subject: content.subject,
      headerText: header?.body ?? null,
      // R-MAHN-01: a customer who is no business gets the notice of § 286 Abs. 3 BGB.
      footerText: await defaultFooterFor(ctx, content.contactId),
      items: content.items,
      totalDiscount: content.totalDiscount,
    },
    'offer',
  );
  await repo.updateOffer(ctx, id, { invoiceId: invoice.id });
  await ctx.emit(
    offerEvents.OfferConverted,
    { offerId: id, invoiceId: invoice.id },
    {
      entity: { type: 'offer', id },
      summary: `Angebot ${row.number ?? ''} in einen Rechnungsentwurf umgewandelt`,
    },
  );
  return { offer: await requireOffer(ctx, id), invoiceId: invoice.id, created: true };
}
