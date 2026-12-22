import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export type SettingsPageProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** `PageHeader` with title and subtitle – no main action: every section saves for itself. */
  header: ReactNode;
  /** The sub-navigation (a list of links with `aria-current="page"`). */
  nav: ReactNode;
  /** The sections (`FormSection` settings), each with its own "Speichern". */
  sections: ReactNode;
};

// UI-CANDIDATE: below about 960 px of content the sub-navigation should become a select above the
// sections (container query). Until the shell exists it only stacks under 768 px.
/**
 * Page type "settings": areas on the left (232), sections on the right in reading width (720).
 * Below 768 px the navigation is a list above the sections.
 */
export function SettingsPage({ header, nav, sections, className, ...rest }: SettingsPageProps) {
  return (
    <div {...rest} className={cn('flex min-w-0 flex-col gap-6 max-narrow:gap-4', className)}>
      {header}
      <div className="flex items-start gap-x-10 gap-y-6 max-narrow:flex-col max-narrow:items-stretch max-narrow:gap-y-4">
        <div className="top-7 w-subnav shrink-0 narrow:sticky max-narrow:w-auto">{nav}</div>
        <div className="flex max-w-content-text min-w-0 flex-1 flex-col gap-2">{sections}</div>
      </div>
    </div>
  );
}
