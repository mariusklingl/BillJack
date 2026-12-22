import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import {
  choiceDescription,
  choiceFocus,
  choiceInput,
  choiceMark,
  choiceRoot,
  choiceText,
} from '../../lib/choice.ts';
import { useFormFieldControl } from '../FormField/field-context.ts';

export type SwitchProps = Omit<
  ComponentProps<'input'>,
  'type' | 'role' | 'checked' | 'defaultChecked' | 'onChange' | 'size'
> & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** What "on" means: "Rechnung automatisch senden". Without it `aria-label` is required. */
  label?: ReactNode;
  /** The consequence when on, or the reason when disabled. */
  description?: ReactNode;
  /** `inline`: switch before the text. `between`: text left, switch right, full width. */
  layout?: 'inline' | 'between';
};

/** An on/off setting that takes effect at once. A native checkbox with `role="switch"`. */
export function Switch({
  checked,
  defaultChecked,
  onCheckedChange,
  label,
  description,
  layout = 'inline',
  className,
  ...rest
}: SwitchProps) {
  const field = useFormFieldControl(rest);
  const between = layout === 'between';
  return (
    <label className={cn(choiceRoot, between && 'flex w-full justify-between gap-4', className)}>
      <input
        {...rest}
        id={field.id}
        type="checkbox"
        role="switch"
        className={cn(choiceInput, 'w-7', between && 'left-auto right-0')}
        aria-describedby={field.describedBy}
        disabled={field.disabled}
        {...(checked === undefined ? { defaultChecked } : { checked })}
        onChange={(event) => onCheckedChange?.(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className={cn(
          choiceMark,
          'relative h-4 w-7 rounded-round border-hairline border-line-field bg-surface-field',
          'transition-colors duration-hover ease-move',
          'group-hover:border-text-muted peer-data-[force~=hover]:border-text-muted',
          'peer-checked:border-accent peer-checked:bg-accent',
          'peer-checked:group-hover:border-accent-hover peer-checked:group-hover:bg-accent-hover',
          'peer-disabled:border-line peer-disabled:bg-surface-disabled peer-disabled:group-hover:border-line',
          'peer-checked:[&>span]:translate-x-3 peer-checked:[&>span]:bg-text-on-accent',
          'peer-disabled:[&>span]:bg-text-disabled',
          between && 'order-last',
          choiceFocus,
        )}
      >
        {/* Thumb 10 wide in a 16 track with 1 border and 2 gap; travels 12 when on. */}
        <span
          className={cn(
            'absolute left-0.5 top-0.5 size-2.5 rounded-round bg-text-muted',
            'transition duration-confirm ease-confirm',
          )}
        />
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
