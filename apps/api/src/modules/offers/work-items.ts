// What offers put on the worklist "Zu erledigen" (PLT-05): open offers whose validity ends
// within the next days – the moment to ask the customer. Reading only.
import type { WorkItem } from '@billjack/contracts';
import { formatMoney, germanDate } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { listExpiringOffers } from './public.ts';

/** Individual entries before the rest is folded into one. */
const MAX_INDIVIDUAL = 10;

async function expiringItems(ctx: Ctx): Promise<WorkItem[]> {
  const today = ctx.clock.today();
  const offers = await listExpiringOffers(ctx);
  const items: WorkItem[] = offers.slice(0, MAX_INDIVIDUAL).map((offer): WorkItem => {
    const who = offer.recipientName === null ? '' : `${offer.recipientName} · `;
    const endsToday = offer.validUntil === today;
    return {
      key: `offers.expiring:${offer.id}`,
      kind: 'offer_expiring',
      severity: endsToday ? 'warning' : 'info',
      title:
        offer.number === null
          ? 'Ein Angebot läuft bald ab'
          : endsToday
            ? `Angebot ${offer.number} läuft heute ab`
            : `Angebot ${offer.number} läuft bald ab`,
      detail: `${who}${formatMoney(offer.grossCents)}${
        offer.validUntil === null ? '' : `, gültig bis ${germanDate(offer.validUntil)}`
      }`,
      href: `/offers/${offer.id}`,
      ...(offer.validUntil === null ? {} : { dueDate: offer.validUntil }),
    };
  });
  const rest = offers.length - items.length;
  if (rest > 0) {
    items.push({
      key: 'offers.expiring:more',
      kind: 'offer_expiring_more',
      severity: 'info',
      title: `${String(rest)} weitere Angebote laufen bald ab`,
      href: '/offers?tab=open',
      count: rest,
    });
  }
  return items;
}

export const expiringOfferItems = defineWorkItems({
  key: 'offers.expiring',
  label: 'Ablaufende Angebote',
  load: expiringItems,
});
