// The list surface shared by Select, Combobox and Menu: one place for the measures
// (components/Select/styles.css: "change them in Select and Combobox together").

/** The floating surface: raised, hairline, overlay shadow, at most 10 rows high. */
export const listSurface =
  'z-popover flex min-w-menu-min flex-col overflow-y-auto rounded-panel border-hairline border-line bg-surface-raised p-1 text-body text-default shadow-overlay max-h-list';

/** One row (32 high, padding 12); `data-highlighted` is the keyboard/pointer position. */
export const listItem =
  'flex min-h-control-sm cursor-pointer select-none items-center gap-2 rounded-control px-3 text-body outline-none transition-colors duration-hover ease-move hover:bg-surface-hover data-[highlighted]:bg-surface-selected data-[highlighted]:font-semibold data-[disabled]:cursor-not-allowed data-[disabled]:text-disabled data-[disabled]:hover:bg-transparent';

export const listItemLabel = 'min-w-0 flex-1 truncate';

/** Meta at the right (customer number, count). */
export const listItemMeta = 'text-meta ms-auto flex-none text-hint';

export const listGroupTitle = 'text-caps px-3 py-1.5 text-hint';

export const listSeparator = 'mx-1 my-1 h-px bg-line';
