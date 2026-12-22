// Where an acquisition falls (R-BEL-08) and what the asset form proposes. The limits and the
// one-year useful life come from § 6 Abs. 2 EStG and the BMF letter of 22.02.2022 – nothing else
// is assumed: useful lives of the official AfA tables are not built in, so every other useful
// life is entered by the person (the form says where to look it up).
import type { AcquisitionClass, AssetClassification, AssetMethod } from '@billjack/contracts';

/**
 * Up to this amount without VAT an acquisition is a work tool, booked at once (R-BEL-08;
 * B9: "≤ 250 € → BA").
 */
export const WORK_EQUIPMENT_LIMIT_CENTS = 250_00;

/**
 * Up to this amount without VAT an acquisition may be written off at once as a low-value asset
 * (§ 6 Abs. 2 EStG, B9: "AK vermindert um einen darin enthaltenen Vorsteuerbetrag 800 €"); above
 * it, it is an asset with depreciation.
 */
export const LOW_VALUE_LIMIT_CENTS = 800_00;

export interface AcquisitionAmounts {
  /** The gross amount of the item, as booked (the costs of a small business, B9). */
  readonly grossCents: number;
  /** The VAT printed on the receipt for the item; `null` if none is stated. */
  readonly statedTaxCents: number | null;
}

/**
 * R-BEL-08: the limits apply to the amount without VAT, also without input tax deduction. With
 * VAT stated on the receipt it is taken off; without, the gross amount counts – the cautious
 * reading, which the interface explains instead of refusing (B9: checked net, booked gross).
 */
export function classifyAcquisition(amounts: AcquisitionAmounts): AssetClassification {
  const stated = amounts.statedTaxCents !== null && amounts.statedTaxCents > 0;
  const netCents = stated ? amounts.grossCents - (amounts.statedTaxCents ?? 0) : amounts.grossCents;
  const kind: AcquisitionClass =
    netCents <= WORK_EQUIPMENT_LIMIT_CENTS
      ? 'work_equipment'
      : netCents <= LOW_VALUE_LIMIT_CENTS
        ? 'low_value'
        : 'asset';
  return { netCents, netBasis: stated ? 'stated' : 'gross', class: kind };
}

/**
 * The highest gross amount whose net value can still be within `LOW_VALUE_LIMIT_CENTS` when the
 * receipt states no VAT: 800 € plus 19 % (B9: "bei 19 %: bis 952 € brutto").
 */
export const LOW_VALUE_GROSS_CEILING_CENTS = 952_00;

/**
 * May the acquisition be written off at once as a low-value asset (`gwg`, R-BEL-08, § 6 Abs. 2
 * EStG)? Compared is the amount without VAT, as for a small business in B9 (checked net, booked
 * gross):
 * - VAT stated on the receipt: the net value decides – up to 800 € `allowed`, above `refused`;
 * - no VAT stated: up to 800 € gross `allowed`; up to 952 € gross only if the person confirms
 *   that the price contains VAT and the net value is within 800 € (`confirm`); above `refused`
 *   (even with 19 % VAT the net value is above 800 €).
 */
export type LowValueCheck = 'allowed' | 'confirm' | 'refused';

export function lowValueCheck(amounts: AcquisitionAmounts): LowValueCheck {
  const { netCents, netBasis } = classifyAcquisition(amounts);
  if (netCents <= LOW_VALUE_LIMIT_CENTS) return 'allowed';
  if (netBasis === 'gross' && amounts.grossCents <= LOW_VALUE_GROSS_CEILING_CENTS) return 'confirm';
  return 'refused';
}

/** The method the form starts with: linear above the limit, else the immediate write-off. */
export function suggestedMethod(classification: AssetClassification): AssetMethod {
  return classification.class === 'asset' ? 'linear' : 'gwg';
}

export interface UsefulLifeSuggestion {
  /** Stable key; the interface names it. */
  readonly key: 'computer_hardware' | 'software';
  readonly method: AssetMethod;
  readonly usefulLifeMonths: number;
}

/**
 * The small list of proposals the form offers. Source: BMF letter of 22.02.2022 (computer
 * hardware and software: a useful life of one year may be assumed, full deduction in the year of
 * acquisition, still to be entered in the Anlage AVEÜR). Other useful lives come from the
 * official AfA tables and are typed in.
 */
export const USEFUL_LIFE_SUGGESTIONS: readonly UsefulLifeSuggestion[] = [
  { key: 'computer_hardware', method: 'one_year_digital', usefulLifeMonths: 12 },
  { key: 'software', method: 'one_year_digital', usefulLifeMonths: 12 },
];
