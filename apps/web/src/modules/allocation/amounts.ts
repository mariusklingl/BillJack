// Integer arithmetic of the allocation dialogs (R-GELD-01: cents, never a float). The server
// decides everything that counts (R-ZUO-02 … R-ZUO-04); this module only prepares the numbers a
// person sees and edits, so the dialog opens with sensible values and shows the rest.

export type AmountTarget = { readonly id: string; readonly openCents: number };

/**
 * Splits what is open on a bank line over the chosen documents in the given order: each gets
 * its whole open amount until the line is used up (a partial amount for the last one).
 */
export function splitLine(
  lineOpenCents: number,
  targets: readonly AmountTarget[],
): Record<string, number> {
  const amounts: Record<string, number> = {};
  let rest = Math.max(0, lineOpenCents);
  for (const target of targets) {
    const amount = Math.min(rest, Math.max(0, target.openCents));
    amounts[target.id] = amount;
    rest -= amount;
  }
  return amounts;
}

export const sumOf = (amounts: Readonly<Record<string, number>>): number =>
  Object.values(amounts).reduce((sum, cents) => sum + cents, 0);

/** What of the line is left after these amounts (negative = more than the line holds). */
export const restOfLine = (lineOpenCents: number, amounts: Readonly<Record<string, number>>) =>
  lineOpenCents - sumOf(amounts);

/**
 * The offer "Zuordnen und Rest ausbuchen" (ALC-04, R-ZUO-04): exactly one document gets less than
 * it has open, and the missing part is not above the limit of the settings. `null` when there is
 * no such offer (several documents, nothing missing, limit 0 or the rest too large).
 */
export function writeoffOffer(
  amounts: Readonly<Record<string, number>>,
  targets: readonly AmountTarget[],
  limitCents: number,
): { readonly targetId: string; readonly restCents: number } | null {
  const [only] = targets;
  if (targets.length !== 1 || only === undefined) return null;
  const rest = only.openCents - (amounts[only.id] ?? 0);
  if (rest <= 0 || limitCents <= 0 || rest > limitCents) return null;
  return { targetId: only.id, restCents: rest };
}
