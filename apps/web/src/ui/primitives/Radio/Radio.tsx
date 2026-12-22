import {
  createContext,
  useContext,
  useId,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn.ts';
import {
  choiceDescription,
  choiceFocus,
  choiceInput,
  choiceMark,
  choiceRoot,
  choiceText,
} from '../../lib/choice.ts';

type GroupContext = {
  name: string;
  value: string | undefined;
  setValue: (value: string) => void;
  variant: 'default' | 'card';
  invalid: boolean;
  disabled: boolean;
  required: boolean;
};

const RadioGroupContext = createContext<GroupContext | null>(null);

export type RadioGroupProps = Omit<ComponentProps<'div'>, 'onChange' | 'defaultValue'> & {
  /** The chosen value (controlled) … */
  value?: string;
  /** … or the start value (uncontrolled). */
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Shared `name` of the native radios; generated when omitted. */
  name?: string;
  /** `card`: every choice is a framed card with a sentence on its consequence. */
  variant?: 'default' | 'card';
  /** `horizontal`: short labels in a row; with cards: equal columns that wrap. */
  orientation?: 'vertical' | 'horizontal';
  invalid?: boolean;
  disabled?: boolean;
  required?: boolean;
};

/**
 * One of two to five choices in a form. Put it in a FormFieldGroup (fieldset + legend), or give it
 * `aria-label` / `aria-labelledby`. Native radios: arrow keys move and choose, Tab leaves the group.
 */
export function RadioGroup({
  value,
  defaultValue,
  onValueChange,
  name,
  variant = 'default',
  orientation = 'vertical',
  invalid = false,
  disabled = false,
  required = false,
  className,
  children,
  ...rest
}: RadioGroupProps) {
  const generated = useId();
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const card = variant === 'card';
  const horizontal = orientation === 'horizontal';
  return (
    <RadioGroupContext
      value={{
        name: name ?? generated,
        value: current,
        setValue: (next) => {
          setInner(next);
          onValueChange?.(next);
        },
        variant,
        invalid,
        disabled,
        required,
      }}
    >
      <div
        role="radiogroup"
        aria-invalid={invalid ? true : undefined}
        {...rest}
        className={cn(
          card && horizontal
            ? 'grid grid-cols-auto-fields gap-2'
            : card
              ? 'flex flex-col gap-2'
              : horizontal
                ? 'flex flex-wrap gap-x-5 gap-y-3'
                : 'flex flex-col gap-3',
          className,
        )}
      >
        {children}
      </div>
    </RadioGroupContext>
  );
}

export type RadioProps = Omit<
  ComponentProps<'input'>,
  'type' | 'name' | 'checked' | 'defaultChecked' | 'onChange' | 'size' | 'value'
> & {
  value: string;
  /** Parallel labels without punctuation: "monatlich · vierteljährlich · jährlich". */
  label: ReactNode;
  /** The consequence, concrete. With cards it is the main text. */
  description?: ReactNode;
};

/** One choice of a RadioGroup. */
export function Radio({ value, label, description, className, disabled, ...rest }: RadioProps) {
  const group = useContext(RadioGroupContext);
  if (!group) throw new Error('Radio must be used inside a RadioGroup.');
  const card = group.variant === 'card';
  const isDisabled = disabled ?? group.disabled;
  const checked = group.value === value;
  return (
    <label
      className={cn(
        choiceRoot,
        card &&
          'w-full rounded-panel border-hairline border-line bg-surface-raised px-4 py-3 hover:border-line-strong hover:bg-surface-hover has-[:checked]:border-accent has-[:checked]:bg-surface-selected has-[:disabled]:bg-surface-disabled has-[[data-force~=hover]]:border-line-strong has-[[data-force~=hover]]:bg-surface-hover',
        card && 'has-[:checked]:hover:bg-surface-selected',
        className,
      )}
    >
      <input
        {...rest}
        type="radio"
        name={group.name}
        value={value}
        checked={checked}
        disabled={isDisabled}
        required={group.required}
        className={cn(choiceInput, card && 'left-4 top-3.5')}
        onChange={() => {
          group.setValue(value);
        }}
      />
      <span
        aria-hidden="true"
        className={cn(
          choiceMark,
          'flex size-check items-center justify-center rounded-round border-hairline border-line-field bg-surface-field',
          'transition-colors duration-hover ease-move',
          'group-hover:border-text-muted peer-data-[force~=hover]:border-text-muted',
          'peer-checked:border-accent',
          group.invalid && 'border-status-critical group-hover:border-status-critical',
          'peer-disabled:border-line peer-disabled:bg-surface-disabled peer-disabled:group-hover:border-line',
          'peer-checked:[&>span]:scale-100',
          choiceFocus,
        )}
      >
        <span className="size-1.5 scale-0 rounded-round bg-accent transition-transform duration-confirm ease-confirm" />
      </span>
      <span className={choiceText}>
        <span className={cn(card && 'font-semibold')}>{label}</span>
        {description ? <span className={choiceDescription}>{description}</span> : null}
      </span>
    </label>
  );
}
