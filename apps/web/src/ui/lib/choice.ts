// Shared by Checkbox, Radio and Switch: a native input lies invisibly over a drawn mark; the label
// is the whole click area. The drawn part reads the input's state through `peer-*`, and a forced
// state of the label (`data-force`, gallery only) through `group-data-*`.

/** The label of one choice: mark first, text after, mark on the first text line. */
export const choiceRoot =
  'group relative inline-flex min-w-0 cursor-pointer items-start gap-2 align-top text-body text-default has-[:disabled]:cursor-not-allowed has-[:disabled]:text-disabled';

/** The invisible native input, exactly over the mark. */
export const choiceInput = 'peer absolute left-0 top-0.5 m-0 size-check cursor-[inherit] opacity-0';

/** Mark position: vertical centre on the first text line (20 − 16) / 2. */
export const choiceMark = 'pointer-events-none mt-0.5 flex-none';

export const choiceText = 'flex min-w-0 flex-col gap-0.5';

/** The description under the label: the consequence or the reason, stays readable when disabled. */
export const choiceDescription = 'text-meta text-muted';

export const choiceFocus = 'peer-focus-visible:focus-ring peer-data-[force~=focus]:focus-ring';
