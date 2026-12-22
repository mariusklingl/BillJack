export type LineItemField = 'name' | 'description' | 'quantity' | 'unit' | 'price' | 'amount';

/** One position. Money is an integer in cents; the quantity is a decimal *text* ("1,5") so no float enters. */
export type LineItem = {
  id: string;
  name: string;
  description: string;
  quantity: string;
  unit: string;
  unitPriceCents: number | null;
  /** The server calculates it (R-…); the table only shows it. In `receipt` it is typed in. */
  amountCents: number | null;
  /** A problem with one cell: the field gets `aria-invalid` and the message appears below it. */
  error?: { field: LineItemField; message: string };
};

export type LineItemTotal = { label: string; cents: number };
