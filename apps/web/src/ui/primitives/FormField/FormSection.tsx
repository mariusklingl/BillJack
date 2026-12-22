import { cva } from 'class-variance-authority';
import { Check, TriangleAlert } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { Icon } from '../Icon/index.ts';

const sectionVariants = cva('flex min-w-0 flex-col', {
  variants: {
    variant: {
      // Editor (invoice, receipt): capitals title, hairline below.
      editor: 'gap-3.5 border-b-hairline border-line py-5',
      // Settings: title, explanation, saving per section.
      settings: 'max-w-content-text gap-5 py-8',
    },
  },
  defaultVariants: { variant: 'editor' },
});

const fieldsVariants = cva('grid min-w-0 gap-4', {
  variants: {
    columns: {
      '1': 'grid-cols-1',
      '2': 'grid-cols-2',
      auto: 'grid-cols-auto-fields',
    },
  },
  defaultVariants: { columns: '1' },
});

export type FormSectionProps = Omit<ComponentProps<'section'>, 'title' | 'children'> & {
  title: string;
  /** Right of the title: a text action or meta ("* Pflichtfeld"). */
  aside?: ReactNode;
  /** One or two sentences that explain the section (mostly in settings). */
  description?: ReactNode;
  /** Columns of the field grid: 1, 2 or as many of at least 200 px as fit (`auto`). */
  columns?: '1' | '2' | 'auto';
  variant?: 'editor' | 'settings';
  /** Only `settings`: status, discard and save (see FormSectionStatus). */
  footer?: ReactNode;
  children: ReactNode;
};

/** A part of a form with a heading; the fields lie in a grid (use `className="col-span-full"` for a whole row). */
export function FormSection({
  title,
  aside,
  description,
  columns = '1',
  variant = 'editor',
  footer,
  className,
  children,
  ...rest
}: FormSectionProps) {
  const headingId = useId();
  const settings = variant === 'settings';
  return (
    <section
      {...rest}
      aria-labelledby={headingId}
      className={cn(sectionVariants({ variant }), className)}
    >
      <div
        className={cn(
          'flex min-w-0 items-baseline justify-between gap-3',
          settings && 'flex-col items-start gap-1',
        )}
      >
        <h2
          id={headingId}
          className={settings ? 'text-subsection text-default' : 'text-caps text-hint'}
        >
          {title}
        </h2>
        {aside ? (
          <span className="text-meta inline-flex items-center gap-2 whitespace-nowrap text-muted">
            {aside}
          </span>
        ) : null}
      </div>
      {description ? <p className="max-w-content-text text-muted">{description}</p> : null}
      <div className={fieldsVariants({ columns })}>{children}</div>
      {settings && footer ? (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">{footer}</div>
      ) : null}
    </section>
  );
}

/** Status in the footer of a settings section: saved (check) or unsaved changes (warning). */
export function FormSectionStatus({
  state,
  children,
}: {
  state: 'saved' | 'dirty';
  /** "Gespeichert · 12.06.2027" / "Nicht gespeicherte Änderungen". */
  children?: ReactNode;
}) {
  const saved = state === 'saved';
  return (
    <span className="text-meta me-auto inline-flex items-center gap-1.5 text-muted">
      <Icon
        icon={saved ? Check : TriangleAlert}
        size="sm"
        className={saved ? 'text-status-positive' : 'text-status-warning'}
      />
      {children ?? uiText(saved ? 'saved' : 'unsavedChanges')}
    </span>
  );
}
