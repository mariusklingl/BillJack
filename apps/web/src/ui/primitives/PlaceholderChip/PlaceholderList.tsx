import { useId, type ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { listGroupTitle, listItem } from '../../lib/listbox.ts';
import { matches } from '../../lib/search.ts';
import { placeholderText } from './PlaceholderChip.messages.ts';
import { PlaceholderChip } from './PlaceholderChip.tsx';

export type PlaceholderItem = {
  token: string;
  /** The German name. */
  label: string;
  /** What it means, with an example from the data: "z. B. RE-2044". Searched, too. */
  description?: string;
};

export type PlaceholderGroup = { label: string; items: readonly PlaceholderItem[] };

/** The items that match what was typed after `{{`, group by group; empty groups are dropped. */
export function filterPlaceholders(
  groups: readonly PlaceholderGroup[],
  query: string,
): PlaceholderGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => matches(query, item.label, item.description, item.token)),
    }))
    .filter((group) => group.items.length > 0);
}

export type PlaceholderListProps = Omit<ComponentProps<'div'>, 'onSelect' | 'children'> & {
  groups: readonly PlaceholderGroup[];
  /** What was typed after `{{`: filters the list. */
  query?: string;
  /** Token of the item at the keyboard position. */
  activeToken?: string | undefined;
  onActiveChange?: (token: string) => void;
  onSelect: (token: string) => void;
  /** Prefix of the option ids, so that a field can point to them (`aria-activedescendant`). */
  idPrefix?: string;
};

/** The id of an option, for `aria-activedescendant` of the field that drives the list. */
export const placeholderOptionId = (prefix: string, token: string) => `${prefix}-${token}`;

/**
 * The list of placeholders: groups with a title, each row the chip and its meaning. A listbox
 * driven from outside (focus stays in the text field: `aria-activedescendant`).
 */
export function PlaceholderList({
  groups,
  query = '',
  activeToken,
  onActiveChange,
  onSelect,
  idPrefix,
  id,
  className,
  ...rest
}: PlaceholderListProps) {
  const generated = useId();
  const prefix = idPrefix ?? generated;
  const shown = filterPlaceholders(groups, query);
  return (
    <div {...rest} className={cn('flex flex-col', className)}>
      {shown.length === 0 ? (
        <p role="status" className="px-3 py-2 text-meta text-muted">
          {placeholderText('none')}
        </p>
      ) : null}
      <ul
        id={id}
        role="listbox"
        aria-label={placeholderText('list')}
        hidden={shown.length === 0}
        className="m-0 flex list-none flex-col p-0"
      >
        {shown.map((group) => (
          <li key={group.label} role="presentation">
            <ul role="group" aria-label={group.label} className="m-0 flex list-none flex-col p-0">
              <li role="presentation" className={listGroupTitle}>
                {group.label}
              </li>
              {group.items.map((item) => (
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keys act on the field (aria-activedescendant)
                <li
                  key={item.token}
                  id={placeholderOptionId(prefix, item.token)}
                  role="option"
                  aria-selected={item.token === activeToken}
                  data-highlighted={item.token === activeToken ? '' : undefined}
                  className={listItem}
                  onMouseDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={() => {
                    onSelect(item.token);
                  }}
                  onMouseMove={() => {
                    onActiveChange?.(item.token);
                  }}
                >
                  <PlaceholderChip token={item.token} label={item.label} />
                  {item.description ? (
                    <span className="min-w-0 truncate text-meta text-muted">
                      <span aria-hidden="true">– </span>
                      {item.description}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
