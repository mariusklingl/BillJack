import { cva } from 'class-variance-authority';
import { CircleAlert } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon } from '../Icon/index.ts';

const fieldsVariants = cva('grid min-w-0 items-start gap-2', {
  variants: {
    variant: {
      equal: 'grid-cols-2',
      // Short + long: PLZ + Ort (1 : 3).
      split: 'grid-cols-4 [&>*:first-child]:col-span-1 [&>*:last-child]:col-span-3',
      // From – to, with the separator between the two fields.
      range: 'flex',
    },
  },
  defaultVariants: { variant: 'equal' },
});

export type FormFieldGroupProps = Omit<ComponentProps<'fieldset'>, 'children'> & {
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  /** `equal`: equal widths · `split`: 1 : 3 · `range`: from – to with a dash. */
  variant?: 'equal' | 'split' | 'range';
  /** The fields. They carry an `aria-label` of their own ("PLZ", "Leistungszeitraum bis"). */
  children: ReactNode;
};

/** One term made of several fields: PLZ + Ort, from – to. A `<fieldset>` with a `<legend>`. */
export function FormFieldGroup({
  label,
  required = false,
  hint,
  error,
  variant = 'equal',
  className,
  children,
  ...rest
}: FormFieldGroupProps) {
  const id = useId();
  const hasError = error !== undefined && error !== '';
  const messageId = `${id}-message`;
  const hasMessage = hasError || (hint !== undefined && hint !== null && hint !== false);
  return (
    <fieldset
      {...rest}
      aria-describedby={hasMessage ? messageId : rest['aria-describedby']}
      className={cn('m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0', className)}
    >
      <legend className="text-meta-strong mb-1.5 float-left w-full p-0 text-default">
        {label}
        {required ? (
          <span aria-hidden="true" className="ms-0.5 text-muted">
            *
          </span>
        ) : null}
      </legend>
      <div className={cn('clear-left', fieldsVariants({ variant }))}>{children}</div>
      {hasError ? (
        <p id={messageId} className="text-meta flex items-start gap-1.5 text-status-critical">
          <Icon icon={CircleAlert} size="sm" className="mt-0.5" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={messageId} className="text-meta flex items-start gap-1.5 text-muted">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}

/** The dash between the two fields of a `range` group. */
export function FormFieldRangeSeparator() {
  return (
    <span aria-hidden="true" className="flex h-control items-center text-muted">
      –
    </span>
  );
}
