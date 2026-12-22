import type { ComponentProps, ReactNode } from 'react';

export type SortDirection = 'asc' | 'desc';

/** The place a column takes in the list form under 768 px. */
export type StackRole = 'lead' | 'amount' | 'meta' | 'foot';

export type DataTableColumn<T> = {
  /** Stable id; sorting and `tree.column` refer to it. */
  key: string;
  /** One word, singular where possible: "Fällig", "Offen". */
  header: string;
  /** What the cell shows. The table shows, it does not calculate. */
  cell: (row: T) => ReactNode;
  /** `end` for amounts, quantities and dates in number columns. */
  align?: 'start' | 'end';
  sortable?: boolean;
  /** Number, date, period: never wraps. */
  nowrap?: boolean;
  /**
   * `anywhere` for free text, keys and addresses: may break inside a word, so a long value never
   * widens the table. `hyphenate` for fixed wording of the app (the name of a form line): the same,
   * but a long word breaks at a syllable where the browser knows the language.
   */
  wrap?: 'anywhere' | 'hyphenate';
  /** The header is only read, not shown (marker, actions). */
  hideHeader?: boolean;
  /** Cell of the summary row under this column (the sum, "4 offene Rechnungen"). */
  footer?: ReactNode;
  /** The footer cell of this column is the row header (`<th scope="row">`, "Summe"). */
  footerRowHeader?: boolean;
  /** Place in the list form; `false` leaves the column out there. */
  stack?: StackRole | false;
  /** Gallery only: shows the hover of the sort header statically (see ui/states.css). */
  'data-force'?: string;
};

export type DataTableSort = {
  key: string;
  direction: SortDirection;
  /** Called with the new order when a sortable header is operated; the caller keeps the state. */
  onChange: (next: { key: string; direction: SortDirection }) => void;
};

type SelectionBase = {
  /** Ids of the selected rows (`multiple`) or the current row (`single`). */
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
};

export type DataTableSelection<T> =
  | (SelectionBase & {
      /** A checkbox per row; Shift extends a range. */
      mode: 'multiple';
      /** Names the row for screen readers: "RE-2046" → "RE-2046 auswählen". */
      rowLabel: (row: T) => string;
    })
  | (SelectionBase & {
      /** The current row of a work queue: marker, bold, `aria-current`. */
      mode: 'single';
    });

export type DataTableRowActions<T> = {
  /** Buttons `quiet` `sm`, each with an `aria-label` that names the row. */
  render: (row: T) => ReactNode;
  /** `hover`: shown on hover, focus in the row and selection; `always` for touch and queues. */
  visible?: 'hover' | 'always';
};

export type DataTableGroups<T> = {
  /** Rows with the same key form one group (one `<tbody>`), in the order they first appear. */
  key: (row: T) => string;
  /** Plural noun: "Zahlungen ohne Beleg". The count is added by the table. */
  label: (key: string, rows: readonly T[]) => string;
  /** Right in the group row: a sum or a side action. */
  aside?: (key: string, rows: readonly T[]) => ReactNode;
};

export type DataTableTree<T> = {
  /** Key of the column that carries the toggle button. */
  column: string;
  level: (row: T) => 0 | 1 | 2;
  /** `undefined`: a row without children. The caller filters the data to what is open. */
  expanded: (row: T) => boolean | undefined;
  onToggle: (row: T) => void;
};

export type DataTableState =
  | { kind: 'ready' }
  | {
      kind: 'loading';
      /** Plural noun for the announcement: "Rechnungen". */ what: string;
      rows?: number;
    }
  | { kind: 'empty'; title: string; description?: string; action?: ReactNode }
  | { kind: 'error'; title: string; description?: string; onRetry: () => void }
  /** Loading more rows failed: the rows stay, a line with a retry link ends the table. */
  | { kind: 'retry'; message: string; onRetry: () => void };

/** What a caller may add to a row: attributes only, never a different look. */
export type DataTableRowProps = Pick<ComponentProps<'tr'>, 'id'> & {
  'data-force'?: string;
};
