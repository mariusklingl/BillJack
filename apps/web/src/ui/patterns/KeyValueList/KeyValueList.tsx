import { cva } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { LockMark } from '../../primitives/LockMark/index.ts';
import { Skeleton } from '../../primitives/Skeleton/index.ts';

// Facts of a document, a movement or a contact as a quiet list of label and value.
// Measures: components/KeyValueList/styles.css – inline: rows padded space-2.5 with a hairline
// between, gap label–value space-3; stacked: gap space-0.5, pairs space-4, no lines;
// columns 2: gap space-8; compact: padding space-1.5, stacked gap space-3.

export type KeyValueItem = {
  label: string;
  /** Text, `<Amount>`, `<Badge>`, a link. `null`/`undefined`: shown as "–". */
  value?: ReactNode;
  /** Under the label: "Stand: Import vom 11.06.2027". */
  hint?: string;
  /** Second line of the value: "Kundennr. 1001", "in 7 Tagen". */
  sub?: ReactNode;
  /** Locked value (document committed): LockMark in front. */
  locked?: boolean;
  /** Sentence instead of "–": what happens ("wird beim Festschreiben vergeben"). */
  empty?: string;
};

const list = cva('m-0 grid text-body', {
  variants: {
    layout: { inline: '', stacked: '' },
    columns: { 1: 'grid-cols-1', 2: 'grid-cols-1 gap-x-8 narrow:grid-cols-2' },
    density: { normal: '', compact: '' },
  },
  compoundVariants: [
    { layout: 'stacked', density: 'normal', class: 'gap-y-4' },
    { layout: 'stacked', density: 'compact', class: 'gap-y-3' },
  ],
  defaultVariants: { layout: 'inline', columns: 1, density: 'normal' },
});

const row = cva('m-0 flex min-w-0', {
  variants: {
    layout: {
      inline: 'items-baseline justify-between gap-3 border-b-hairline border-line last:border-b-0',
      stacked: 'flex-col gap-0.5',
    },
    density: { normal: '', compact: '' },
  },
  compoundVariants: [
    { layout: 'inline', density: 'normal', class: 'py-2.5 first:pt-0 last:pb-0' },
    { layout: 'inline', density: 'compact', class: 'py-1.5 first:pt-0 last:pb-0' },
  ],
  defaultVariants: { layout: 'inline', density: 'normal' },
});

export type KeyValueListProps = Omit<ComponentProps<'dl'>, 'children'> & {
  items: readonly KeyValueItem[];
  layout?: 'inline' | 'stacked';
  columns?: 1 | 2;
  density?: 'normal' | 'compact';
  /** Data is coming: the values become skeleton lines, the labels stay. */
  loading?: boolean;
};

export function KeyValueList({
  items,
  layout = 'inline',
  columns = 1,
  density = 'normal',
  loading = false,
  className,
  ...rest
}: KeyValueListProps) {
  const inline = layout === 'inline';
  return (
    <dl
      aria-busy={loading || undefined}
      {...rest}
      className={cn(list({ layout, columns, density }), className)}
    >
      {items.map((item) => {
        const missing = item.value === null || item.value === undefined || item.value === '';
        return (
          <div key={item.label} className={row({ layout, density })}>
            <dt className="flex-none text-meta text-muted">
              {item.label}
              {item.hint ? <span className="block text-hint">{item.hint}</span> : null}
            </dt>
            <dd
              className={cn(
                'm-0 flex min-w-0 flex-col gap-0.5 tabular-nums',
                loading && 'flex-1',
                inline ? 'items-end text-end' : 'items-start',
              )}
            >
              {loading ? (
                <Skeleton width="60%" />
              ) : (
                <>
                  <span className="inline-flex max-w-full items-center gap-1.5">
                    {item.locked ? <LockMark /> : null}
                    {missing ? <span className="text-hint">{item.empty ?? '–'}</span> : item.value}
                  </span>
                  {item.sub ? <span className="text-meta text-muted">{item.sub}</span> : null}
                </>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
