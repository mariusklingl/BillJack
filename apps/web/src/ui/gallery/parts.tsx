// Layout helpers for gallery pages (the equivalent of the bj-demo helpers of the design system).
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

/** Group title in capitals with a line below. */
export function GallerySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 first:mt-0">
      <h2 className="text-caps text-hint border-b-hairline border-line-total mb-3 pb-2">{title}</h2>
      {children}
    </section>
  );
}

/** A label on the left and examples next to each other, a hairline below. */
export function GalleryRow({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="border-b-hairline border-line flex flex-wrap items-center gap-x-4 gap-y-3 py-2.5">
      <span className="text-meta text-muted w-label shrink-0">{label}</span>
      <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-3', className)}>{children}</div>
    </div>
  );
}

/** A column with space between the examples. */
export function GalleryColumn({ children, className }: ComponentProps<'div'>) {
  return <div className={cn('flex min-w-0 flex-col gap-3', className)}>{children}</div>;
}

/** Fixed width for fields and cards that would otherwise fill the whole row. */
export function GallerySlot({
  children,
  wide = false,
  className,
}: {
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0 max-w-full shrink', wide ? 'w-dialog' : 'w-dialog-sm', className)}>
      {children}
    </div>
  );
}

/** Example on paper (`raised`), on a selected row (`selected`) or on the tray (`tray`). */
export function GalleryPanel({
  surface = 'raised',
  children,
  className,
}: {
  surface?: 'raised' | 'selected' | 'tray' | 'page';
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-panel flex flex-wrap items-center gap-2 p-4',
        surface === 'raised' && 'bg-surface-raised border-hairline border-line',
        surface === 'selected' && 'bg-surface-selected border-hairline border-line',
        surface === 'tray' && 'bg-surface-tray',
        surface === 'page' && 'bg-surface',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function GalleryGrid({ children, columns = 2 }: { children: ReactNode; columns?: 2 | 3 }) {
  return (
    <div className={cn('grid items-start gap-6', columns === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
      {children}
    </div>
  );
}

export type ForcedState = 'hover' | 'focus' | 'active';

/**
 * Shows a real state statically: `<Button {...forced('hover')}>`. The attribute is read by the
 * interaction variants in ui/states.css; only gallery pages use it.
 */
export function forced(state: ForcedState): { 'data-force': ForcedState } {
  return { 'data-force': state };
}

/** A table of states: one row per variant, one column per state. */
export function GalleryMatrix<Row extends string>({
  rows,
  states,
  render,
}: {
  rows: readonly Row[];
  states: readonly string[];
  render: (row: Row, state: string) => ReactNode;
}) {
  return (
    <table className="border-separate border-spacing-0">
      <thead>
        <tr>
          <th scope="col" />
          {states.map((state) => (
            <th
              key={state}
              scope="col"
              className="text-meta text-muted py-2 pr-4 text-start font-regular whitespace-nowrap"
            >
              {state}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row}>
            <th
              scope="row"
              className="text-meta text-muted py-2 pr-4 text-start font-regular whitespace-nowrap"
            >
              {row}
            </th>
            {states.map((state) => (
              <td key={state} className="py-2 pr-4 align-middle">
                {render(row, state)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
