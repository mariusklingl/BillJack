// The shape of a suggestion (rule or AI). UI-CANDIDATE: the type belongs to packages/contracts
// (`Suggestion`); it is kept here until the contract exists, with the same field names.

/** `receipt`: the fields of a receipt read from its file (AI). */
export type SuggestionKind = 'match' | 'category' | 'contact' | 'text' | 'receipt';

export type Suggestion = {
  kind: SuggestionKind;
  confidence: 'certain' | 'likely';
  source: 'rule' | 'ai';
  /** `title` + `detail` (+ `amount` in cents); for `kind: 'text'` the suggested text goes to `title`. */
  subject: {
    title: string;
    detail?: string;
    /** Integer cents (R-GELD-01). */
    amount?: number;
    currency?: string;
    /** A second amount in the account currency, shown behind the first. */
    amountSecondary?: number;
  };
  /** One sentence: why. */
  reason: string;
  /** One sentence: what holds after accepting. */
  consequence?: string;
};
