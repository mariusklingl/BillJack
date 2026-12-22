import { Check, ChevronDown } from 'lucide-react';
import { Select as RadixSelect } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldFrame } from '../../lib/field.ts';
import { listGroupTitle, listItem, listItemMeta, listSurface } from '../../lib/listbox.ts';
import { useFormFieldControl } from '../FormField/field-context.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';

export type SelectOption = {
  value: string;
  label: string;
  icon?: IconComponent;
  /** Right in the row, hint-coloured; for a disabled option it names the reason. */
  meta?: string;
  disabled?: boolean;
};

export type SelectGroup = { label: string; options: readonly SelectOption[] };

export type SelectProps = Omit<
  ComponentProps<'button'>,
  'value' | 'defaultValue' | 'onChange' | 'children'
> & {
  /** A flat list … */
  options?: readonly SelectOption[];
  /** … or groups with a title. */
  groups?: readonly SelectGroup[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Text while nothing is chosen: the action ("Konto wählen"). */
  placeholder?: string;
  icon?: IconComponent;
  size?: 'md' | 'sm';
  invalid?: boolean;
  warning?: boolean;
  /** Name for a native form post. */
  name?: string;
};

function Option({ option }: { option: SelectOption }) {
  return (
    <RadixSelect.Item
      value={option.value}
      disabled={option.disabled}
      className={cn(listItem, 'data-[highlighted]:-outline-offset-2')}
    >
      {option.icon ? <Icon icon={option.icon} className="text-muted" /> : null}
      <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
      {option.meta ? <span className={listItemMeta}>{option.meta}</span> : null}
      <RadixSelect.ItemIndicator className="ms-auto flex-none text-accent-text">
        <Icon icon={Check} />
      </RadixSelect.ItemIndicator>
    </RadixSelect.Item>
  );
}

/**
 * One value out of a short, fixed list (up to about ten). Radix Select: ↵ / Space / ↓ open, arrows
 * move, typing jumps, ↵ chooses, Esc closes without change. Longer or growing lists: Combobox.
 */
export function Select({
  options,
  groups,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  icon,
  size,
  invalid,
  warning,
  name,
  className,
  ref,
  ...rest
}: SelectProps) {
  const field = useFormFieldControl({ ...rest, invalid, warning, size });
  const state = field.disabled
    ? 'disabled'
    : field.invalid
      ? 'error'
      : field.warning
        ? 'warning'
        : 'default';
  const content: ReactNode = groups
    ? groups.map((group) => (
        <RadixSelect.Group key={group.label}>
          <RadixSelect.Label className={listGroupTitle}>{group.label}</RadixSelect.Label>
          {group.options.map((option) => (
            <Option key={option.value} option={option} />
          ))}
        </RadixSelect.Group>
      ))
    : options?.map((option) => <Option key={option.value} option={option} />);

  return (
    <RadixSelect.Root
      {...(value === undefined ? { defaultValue } : { value })}
      {...(onValueChange ? { onValueChange } : {})}
      name={name}
      disabled={field.disabled}
      required={field.required}
    >
      <RadixSelect.Trigger
        {...rest}
        ref={ref}
        id={field.id}
        aria-describedby={field.describedBy}
        aria-invalid={field.invalid ? true : undefined}
        className={cn(fieldFrame({ size: field.size, state, kind: 'trigger' }), 'group', className)}
      >
        {icon ? <Icon icon={icon} className="text-muted" /> : null}
        <span
          className={cn('min-w-0 flex-1 truncate text-start', field.disabled && 'text-disabled')}
        >
          <RadixSelect.Value placeholder={<span className="text-hint">{placeholder}</span>} />
        </span>
        <RadixSelect.Icon asChild>
          <Icon
            icon={ChevronDown}
            className={cn(
              'flex-none text-muted transition-transform duration-fade ease-fade group-data-[state=open]:rotate-180',
              field.disabled && 'text-disabled',
            )}
          />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          className={cn(listSurface, 'w-trigger')}
        >
          <RadixSelect.Viewport>{content}</RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
