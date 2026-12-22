import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../../primitives/Icon/index.ts';

// The parts a cell is made of (components/DataTable/README.md "Zellteile"). Amounts are an
// Amount, states a Badge; they are passed in as children.

export type DataTableLeadProps = Omit<ComponentProps<'span'>, 'title'> & {
  /** The full text for the `title`: the cell is cut with "…" above `size-col-lead-max`. */
  title?: string;
  /** Bold: the main value of the row (partner, number). */
  primary?: boolean;
  /** A symbol before the value (document kind). The lock is a LockMark `icon`, passed as `children`. */
  icon?: IconComponent;
  children: ReactNode;
};

/** The leading value of a row, one line, cut with an ellipsis. */
export function DataTableLead({
  title,
  primary,
  icon,
  className,
  children,
  ...rest
}: DataTableLeadProps) {
  return (
    <span
      {...rest}
      title={title ?? (typeof children === 'string' ? children : undefined)}
      className={cn(
        'inline-block max-w-col-lead-max overflow-hidden align-top text-ellipsis whitespace-nowrap',
        primary && 'font-semibold',
        className,
      )}
    >
      {icon ? <Icon icon={icon} size="sm" className="me-1.5 -mb-0.5 text-muted" /> : null}
      {children}
    </span>
  );
}

/** A second line in a cell (purpose, product, "seit 12 Tagen"); inline in a compact table. */
export function DataTableSub({ className, ...rest }: ComponentProps<'span'>) {
  return (
    <span
      {...rest}
      className={cn(
        'text-meta mt-0.5 block font-regular text-muted',
        'group-data-[density=compact]/dt:ms-2 group-data-[density=compact]/dt:mt-0 group-data-[density=compact]/dt:inline',
        className,
      )}
    />
  );
}
