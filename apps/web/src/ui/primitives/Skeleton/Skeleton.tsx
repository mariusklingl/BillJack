import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';

const skeletonVariants = cva(
  'block w-skeleton animate-pulse-skeleton rounded-badge motion-reduce:animate-none',
  {
    variants: {
      shape: {
        // A 20 px text line: bar 12 high with 4 above and below.
        line: 'my-1 h-3',
        title: 'my-1 h-5',
        figure: 'my-2 h-8',
        control: 'h-control rounded-control',
        // Fills the space it is given: chart, image, preview.
        block: 'h-full min-h-16 w-full',
        // A whole key-figure tile in one element.
        // THEME-GAP: the tile is 96 high in the design; 16 (64) is the largest step on the scale.
        tile: 'h-16 w-full rounded-panel',
      },
      surface: { app: 'bg-line', paper: 'bg-doc-line' },
    },
    defaultVariants: { shape: 'line', surface: 'app' },
  },
);

export type SkeletonProps = Omit<ComponentProps<'span'>, 'children' | 'style'> &
  VariantProps<typeof skeletonVariants> & {
    /** Share of the row, `"60%"`: vary it per line so it looks like text. */
    width?: `${number}%`;
  };

/** A placeholder bar. Silent (`aria-hidden`): the area carries `aria-busy` and one status text. */
export function Skeleton({ shape, surface, width, className, ...rest }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      {...rest}
      style={{ '--skeleton-width': width }}
      className={cn(skeletonVariants({ shape, surface }), className)}
    />
  );
}

/** The one announcement of a loading area ("Rechnungen werden geladen"), once per area. */
export function SkeletonStatus({ children }: { children: string }) {
  return (
    <span role="status" className="sr-only">
      {children}
    </span>
  );
}

/** Label · key figure · addition, as the real StatTile is built. */
function Stat() {
  return (
    <div aria-hidden="true" className="flex min-w-0 flex-col">
      <Skeleton width="40%" />
      <Skeleton shape="figure" width="60%" />
      <Skeleton width="30%" />
    </div>
  );
}

/** A sheet of paper (210 : 297) on the tray, with head, address, subject, items and total. */
function Document() {
  return (
    <div aria-hidden="true" className="flex justify-center rounded-panel bg-surface-tray p-6">
      <div className="flex aspect-a4 w-full max-w-paper-preview flex-col rounded-paper bg-doc-paper px-8 py-10 shadow-paper">
        <div className="flex justify-between gap-6">
          <Skeleton surface="paper" width="30%" />
          <Skeleton surface="paper" width="20%" />
        </div>
        <div className="h-6 flex-none" />
        <Skeleton surface="paper" width="35%" />
        <Skeleton surface="paper" width="28%" />
        <div className="h-6 flex-none" />
        <Skeleton surface="paper" shape="title" width="55%" />
        <div className="h-6 flex-none" />
        {(['70%', '70%', '50%', '60%'] as const).map((w, i) => (
          <div key={i} className="flex justify-between gap-6">
            <Skeleton surface="paper" width={w} />
            <Skeleton surface="paper" width="15%" />
          </div>
        ))}
        <div className="flex-1" />
        <div className="flex justify-end">
          <Skeleton surface="paper" shape="title" width="30%" />
        </div>
      </div>
    </div>
  );
}

Skeleton.Stat = Stat;
Skeleton.Document = Document;
export const skeletonBusyLabel = (what: string) => uiText('loadingWhat', { what });
