// R-PAY-01: the GiroCode of a printed document. Every value comes from the same snapshot the PDF
// prints – the bank account of the sender, the total, the number – so the code can never ask for
// another amount or another account than the sheet it stands on.
import type { DocumentSnapshot } from '@billjack/contracts';
import { buildEpcPayload } from './epc.ts';

/** What the PDF renderer draws as a QR code (`DocumentAssets.paymentCode` of `packages/pdf`). */
export interface PaymentCode {
  readonly payload: string;
}

/**
 * The GiroCode of a finalized invoice, or `null` when it gets none:
 * the switch is off, the document is a correction or still a draft (no number), the total is not
 * above 0, the sender prints no bank account, or the payload cannot be built (`buildEpcPayload`).
 */
export function documentPaymentCode(
  document: DocumentSnapshot,
  options: { readonly enabled: boolean },
): PaymentCode | null {
  if (!options.enabled) return null;
  if (document.kind !== 'invoice' || document.correction !== null) return null;
  if (document.number === null) return null;
  if (document.currency !== 'EUR' || document.grossCents <= 0) return null;
  const bank = document.issuer.bank;
  if (bank === null) return null;
  const payload = buildEpcPayload({
    // The holder of the account is who the payer's bank compares the name with; the name of
    // the company stands in when the holder is empty.
    name: bank.holder.trim() === '' ? document.issuer.name : bank.holder,
    iban: bank.iban,
    bic: bank.bic,
    amountCents: document.grossCents,
    remittance: document.number,
  });
  return payload === null ? null : { payload };
}
