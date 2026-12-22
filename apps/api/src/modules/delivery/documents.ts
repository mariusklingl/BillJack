// The documents that can be sent, behind one shape: invoices and corrections
// (`invoices/public.ts`), offers (`offers/public.ts`) and reminder / dunning letters
// (`dunning/public.ts`). Each says whether it is finalized, which
// stored PDF is attached, what the dialog's subject and text start with, and how a sending is
// marked. Nothing else in this module knows the kinds apart.
import type { FileRef, MailEntity } from '@billjack/contracts';
import { germanDate, formatMoney } from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import { getDunningNotice, getDunningNoticePdf, markDunningNoticeSent } from '../dunning/public.ts';
import { getInvoice, getInvoicePdf, markSent as markInvoiceSent } from '../invoices/public.ts';
import { getOfferForMail, getOfferPdf, markOfferSent } from '../offers/public.ts';
import { getTextTemplate } from '../settings/public.ts';
import {
  FALLBACK_TEMPLATES,
  OFFER_TEMPLATE,
  placeholderValuesOf,
  resolveTexts,
  templateKindOf,
  type ResolvedTexts,
} from './texts.ts';

export interface MailDocument {
  readonly contactId: string | null;
  /** The number, for the audit log. */
  readonly number: string | null;
  /** The stored PDF to attach; `null` while the document is not finalized. */
  readonly pdf: FileRef | null;
  /** Subject and text the dialog starts with, placeholders resolved as plain text. */
  compose(greeting: string | null): Promise<ResolvedTexts>;
}

/** The document behind a mail; `NOT_FOUND` when it is unknown in this workspace. */
export async function mailDocumentOf(ctx: Ctx, entity: MailEntity): Promise<MailDocument> {
  if (entity.type === 'dunning_notice') {
    const notice = await getDunningNotice(ctx, entity.id);
    if (!notice) throw notFound('Document');
    // Subject and text were resolved when the letter was written (from the level's templates).
    return {
      contactId: notice.contactId,
      number: notice.invoiceNumber,
      pdf: notice.pdf,
      compose: () =>
        Promise.resolve({ subject: notice.subject, body: notice.mailBody, missing: [] }),
    };
  }
  if (entity.type === 'offer') {
    const found = await getOfferForMail(ctx, entity.id);
    if (!found) throw notFound('Document');
    const { offer, issuer } = found;
    return {
      contactId: offer.contactId,
      number: offer.number,
      pdf: offer.finalizedAt === null ? null : offer.pdf,
      compose: (greeting) =>
        Promise.resolve(
          resolveTexts(OFFER_TEMPLATE(offer.validUntil ? germanDate(offer.validUntil) : null), {
            'company.name': issuer?.name ?? null,
            'company.owner': issuer?.owner ?? null,
            'contact.greeting': greeting,
            'contact.name': offer.recipient?.name ?? null,
            'contact.person': offer.recipient?.contactPerson ?? null,
            'contact.number': offer.recipient?.number ?? null,
            'document.number': offer.number,
            'document.date': offer.offerDate === null ? null : germanDate(offer.offerDate),
            'document.subject': offer.subject,
            'document.total': formatMoney(offer.grossCents),
          }),
        ),
    };
  }
  const invoice = await getInvoice(ctx, entity.id);
  if (!invoice) throw notFound('Document');
  return {
    contactId: invoice.contactId,
    number: invoice.number,
    pdf: invoice.finalizedAt === null ? null : invoice.pdf,
    compose: async (greeting) => {
      const kind = templateKindOf(invoice);
      const template = await getTextTemplate(ctx, kind);
      return resolveTexts(
        template?.subject
          ? { subject: template.subject, body: template.body }
          : FALLBACK_TEMPLATES[kind],
        placeholderValuesOf(invoice, greeting),
      );
    },
  };
}

/** The bytes of the stored PDF; `null` when it cannot be read (no longer finalized, unknown). */
export async function readAttachment(
  ctx: Ctx,
  entity: MailEntity,
): Promise<{ ref: FileRef; bytes: Uint8Array } | null> {
  try {
    if (entity.type === 'dunning_notice') return await getDunningNoticePdf(ctx, entity.id);
    return entity.type === 'offer'
      ? await getOfferPdf(ctx, entity.id)
      : await getInvoicePdf(ctx, entity.id);
  } catch {
    return null;
  }
}

/** R-RE-09: sending is a mark on the document, set once. */
export async function markDocumentSent(ctx: Ctx, entity: MailEntity, at: Date): Promise<void> {
  if (entity.type === 'offer') await markOfferSent(ctx, entity.id, at);
  else if (entity.type === 'dunning_notice') await markDunningNoticeSent(ctx, entity.id, at);
  else await markInvoiceSent(ctx, entity.id, at);
}
