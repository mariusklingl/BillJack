import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export type DetailPageProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** `PageHeader` with path, status, subtitle and the main action. */
  header: ReactNode;
  /** A `Banner` above the content ("Storniert durch GU-1003"). */
  banner?: ReactNode;
  /** What the object is: the document, or the table of its records. Grows. */
  primary: ReactNode;
  /** What to know and do about it: facts, payment, history. Stays while scrolling. */
  secondary: ReactNode;
};

/**
 * Page type "detail": one object. Left what it is, right what you can know and do with it. The two
 * columns stand side by side while both have their minimum width (480 and 420), otherwise the right
 * one slides below the left one – flex wrap, no media query.
 */
export function DetailPage({
  header,
  banner,
  primary,
  secondary,
  className,
  ...rest
}: DetailPageProps) {
  return (
    <div {...rest} className={cn('flex min-w-0 flex-col gap-6 max-narrow:gap-4', className)}>
      {header}
      {banner}
      <div className="flex flex-wrap items-start gap-x-8 gap-y-6 max-narrow:gap-y-4">
        <div className="flex min-w-0 shrink grow-999 basis-column-primary-min flex-col gap-6">
          {primary}
        </div>
        <div className="top-7 flex min-w-0 shrink grow basis-column-secondary-min flex-col gap-6 narrow:sticky">
          {secondary}
        </div>
      </div>
    </div>
  );
}
