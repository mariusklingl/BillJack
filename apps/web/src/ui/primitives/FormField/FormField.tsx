import { cva } from 'class-variance-authority';
import { CircleAlert, KeyRound, Lock, TriangleAlert } from 'lucide-react';
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { Button } from '../Button/index.ts';
import { Icon } from '../Icon/index.ts';
import { Input } from '../Input/index.ts';
import { FormFieldContext, type FormFieldContextValue } from './field-context.ts';

// FormField wraps every control with label, required mark, hint, error and warning. The design
// system's FormField has nine props; here it has eight, and the rest is composed:
//   - `span` (whole row in a section grid) is placement from outside: className="col-span-full"
//   - `size` is part of `layout`: stacked · inline · inline-sm
//   - FormField.Secret and FormField.Fixed are children instead of more props
//   - FormFieldGroup and FormSection are their own blocks (FormFieldGroup.tsx, FormSection.tsx)

const fieldVariants = cva('flex min-w-0', {
  variants: {
    layout: {
      stacked: 'flex-col gap-1.5',
      inline: 'gap-x-4',
      'inline-sm': 'gap-x-4',
    },
  },
  defaultVariants: { layout: 'stacked' },
});

export type FormFieldProps = Omit<ComponentProps<'div'>, 'children' | 'id'> & {
  /** The label: a noun, without colon. Required. */
  label: string;
  /** Asterisk behind the label and `required` on the control. */
  required?: boolean;
  /** One line under the control: the consequence or the format. */
  hint?: ReactNode;
  /** Replaces the hint, marks the control invalid (`aria-invalid`). Says what to do. */
  error?: string;
  /** "Prüfen: …" with the finding and its consequence; replaces the hint. An error wins. */
  warning?: ReactNode;
  /** Extra at the right of the label line: counter, text action. */
  aside?: ReactNode;
  /** `stacked`: label above. `inline`: label left (160 wide). `inline-sm`: inline with small fields. */
  layout?: 'stacked' | 'inline' | 'inline-sm';
  /** Dims the label; the control must be disabled itself or by this prop (read through context). */
  disabled?: boolean;
  /** Exactly one control, or FormField.Secret / FormField.Fixed. */
  children: ReactNode;
};

export function FormField({
  label,
  required = false,
  hint,
  error,
  warning,
  aside,
  layout = 'stacked',
  disabled = false,
  className,
  children,
  ...rest
}: FormFieldProps) {
  const id = useId();
  const hasError = error !== undefined && error !== '';
  const hasWarning = !hasError && warning !== undefined && warning !== null && warning !== false;
  const hasHint = !hasError && !hasWarning && hint !== undefined && hint !== null && hint !== false;
  const messageId = `${id}-message`;
  const inline = layout !== 'stacked';
  const size = layout === 'inline-sm' ? 'sm' : 'md';

  const context: FormFieldContextValue = {
    id,
    describedBy: hasError || hasWarning || hasHint ? messageId : undefined,
    invalid: hasError,
    warning: hasWarning,
    required,
    disabled,
    size,
  };

  const labelLine = (
    <div
      className={cn(
        'flex min-w-0 items-baseline justify-between gap-2',
        inline && 'h-control flex-col items-start justify-center gap-0.5',
        inline && size === 'sm' && 'h-control-sm',
      )}
    >
      <label
        htmlFor={id}
        className={cn('text-meta-strong text-default', disabled && 'text-disabled')}
      >
        {label}
        {required ? (
          <span aria-hidden="true" className={cn('ms-0.5 text-muted', disabled && 'text-disabled')}>
            *
          </span>
        ) : null}
      </label>
      {aside ? (
        <span className="text-meta inline-flex items-center gap-2 whitespace-nowrap text-muted">
          {aside}
        </span>
      ) : null}
    </div>
  );

  return (
    <FormFieldContext value={context}>
      <div {...rest} className={cn(fieldVariants({ layout }), className)}>
        <div className={cn(inline && 'w-label shrink-0')}>{labelLine}</div>
        <div className={cn('flex min-w-0 flex-col gap-1.5', inline && 'flex-1')}>
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 [&>*]:min-w-0">
            {children}
          </div>
          {hasError ? (
            <p id={messageId} className="text-meta flex items-start gap-1.5 text-status-critical">
              <Icon icon={CircleAlert} size="sm" className="mt-0.5" />
              <span>{error}</span>
            </p>
          ) : hasWarning ? (
            <p id={messageId} className="text-meta flex items-start gap-1.5 text-status-warning">
              <Icon icon={TriangleAlert} size="sm" className="mt-0.5" />
              <span>
                <span className="font-semibold">{uiText('check')}</span> {warning}
              </span>
            </p>
          ) : hasHint ? (
            <p id={messageId} className="text-meta flex items-start gap-1.5 text-muted">
              {hint}
            </p>
          ) : null}
        </div>
      </div>
    </FormFieldContext>
  );
}

// ── Secret: a value that is never shown again ─────────────────────────────────────────────

export type FormFieldSecretProps = {
  /** Date of the last setting ("02.03.2027"). Without it the secret is not set yet. */
  setAt?: string;
  /** Who set it ("Jana Petersen"). */
  setBy?: string;
  /** Called with the new value when the user changes it (the old one stays until saved). */
  onChange?: (value: string) => void;
  /** The object, for the button name: "Passwort" → "Passwort ändern …". */
  objectName: string;
};

function Secret({ setAt, setBy, onChange, objectName }: FormFieldSecretProps) {
  const [editing, setEditing] = useState(false);
  const labelId = useId();
  const isSet = setAt !== undefined;
  if (editing) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Input
          type="password"
          autoComplete="new-password"
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the user just asked to change the secret
          autoFocus
          className="flex-1"
          onChange={(event) => onChange?.(event.target.value)}
        />
        <Button
          variant="quiet"
          size="sm"
          onClick={() => {
            setEditing(false);
          }}
        >
          {uiText('cancel')}
        </Button>
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className={cn(
        'text-body flex min-h-control min-w-0 flex-1 items-center gap-2 rounded-control border-hairline border-line ps-2.5 pe-1',
        !isSet && 'border-dashed border-line-field',
      )}
    >
      <Icon icon={KeyRound} className="text-muted" />
      <span id={labelId} className={cn('min-w-0 flex-1 truncate', !isSet && 'text-muted')}>
        {isSet ? (
          <>
            {uiText('secretSetOn', { date: setAt })}
            {setBy ? (
              <span className="text-muted"> · {uiText('secretBy', { name: setBy })}</span>
            ) : null}
          </>
        ) : (
          uiText('secretNotSet')
        )}
      </span>
      <Button
        variant="quiet"
        size="sm"
        aria-label={`${objectName} ${isSet ? uiText('secretChange') : uiText('secretSet')}`}
        onClick={() => {
          setEditing(true);
        }}
      >
        {isSet ? uiText('secretChange') : uiText('secretSet')}
      </Button>
    </div>
  );
}

// ── Fixed: a text a rule dictates ─────────────────────────────────────────────────────────

/** A text that a specialist rule dictates (for example the § 19 note). Not a field. */
function Fixed({ children }: { children: ReactNode }) {
  return (
    <div
      role="group"
      className="text-body flex min-w-0 flex-1 items-start gap-2 rounded-control border-hairline border-line px-2.5 py-2"
    >
      <Icon icon={Lock} className="mt-0.5 text-muted" />
      <span className="min-w-0">{children}</span>
    </div>
  );
}

FormField.Secret = Secret;
FormField.Fixed = Fixed;
