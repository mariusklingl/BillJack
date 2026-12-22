import { Check, Minus } from 'lucide-react';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import {
  choiceDescription,
  choiceFocus,
  choiceInput,
  choiceMark,
  choiceRoot,
  choiceText,
} from '../../lib/choice.ts';
import { mergeRefs } from '../../lib/refs.ts';
import { useFormFieldControl } from '../FormField/field-context.ts';

export type CheckboxProps = Omit<
  ComponentProps<'input'>,
  'type' | 'checked' | 'defaultChecked' | 'onChange' | 'size'
> & {
  /** Controlled value. `"indeterminate"`: part of a selection (header of a table). */
  checked?: boolean | 'indeterminate';
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Text to the right: a statement that is true when ticked. Without it `aria-label` is required. */
  label?: ReactNode;
  /** A sentence below: the consequence or the reason. */
  description?: ReactNode;
  invalid?: boolean;
};

/** A yes/no value or one of several independent options. A native checkbox with a drawn box. */
export function Checkbox({
  checked,
  defaultChecked,
  onCheckedChange,
  label,
  description,
  invalid,
  className,
  ref,
  ...rest
}: CheckboxProps) {
  const field = useFormFieldControl({ ...rest, invalid });
  const inputRef = useRef<HTMLInputElement>(null);
  const indeterminate = checked === 'indeterminate';
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  }, [indeterminate, checked]);

  return (
    <label className={cn(choiceRoot, className)}>
      <input
        {...rest}
        ref={mergeRefs(inputRef, ref)}
        id={field.id}
        type="checkbox"
        className={choiceInput}
        aria-describedby={field.describedBy}
        aria-invalid={field.invalid ? true : undefined}
        required={field.required}
        disabled={field.disabled}
        {...(checked === undefined ? { defaultChecked } : { checked: checked === true })}
        onChange={(event) => onCheckedChange?.(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className={cn(
          choiceMark,
          'size-check items-center justify-center rounded-badge border-hairline border-line-field bg-surface-field text-on-accent',
          'transition-colors duration-hover ease-move',
          'group-hover:border-text-muted peer-data-[force~=hover]:border-text-muted',
          'peer-checked:border-accent peer-checked:bg-accent peer-indeterminate:border-accent peer-indeterminate:bg-accent',
          'peer-checked:group-hover:border-accent-hover peer-checked:group-hover:bg-accent-hover',
          'peer-indeterminate:group-hover:border-accent-hover peer-indeterminate:group-hover:bg-accent-hover',
          field.invalid && 'border-status-critical group-hover:border-status-critical',
          'peer-disabled:border-line peer-disabled:bg-surface-disabled peer-disabled:text-disabled',
          'peer-disabled:group-hover:border-line',
          'peer-checked:[&>[data-mark=check]]:block peer-indeterminate:[&>[data-mark=check]]:hidden peer-indeterminate:[&>[data-mark=dash]]:block',
          choiceFocus,
        )}
      >
        <Check data-mark="check" strokeWidth={3} className="hidden size-3" />
        <Minus data-mark="dash" strokeWidth={3} className="hidden size-3" />
      </span>
      {label || description ? (
        <span className={choiceText}>
          {label ? <span>{label}</span> : null}
          {description ? <span className={choiceDescription}>{description}</span> : null}
        </span>
      ) : null}
    </label>
  );
}
