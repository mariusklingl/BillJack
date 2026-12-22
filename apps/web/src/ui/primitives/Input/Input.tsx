import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldAddon, fieldControl, fieldFrame, fieldIcon } from '../../lib/field.ts';
import { useFormFieldControl } from '../FormField/field-context.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';

type InputOwnProps = {
  size?: NonNullable<VariantProps<typeof fieldFrame>['size']>;
  /** Icon in front (Lucide, 16 px, muted). */
  icon?: IconComponent;
  /** After the text: a unit ("€", "Std.") or a shortcut (`<Kbd>`). */
  addon?: ReactNode;
  /** Error (`aria-invalid`). Inside a FormField this comes from its `error`. */
  invalid?: boolean;
  /** Warning: border in the warning colour, saving stays possible. Comes from FormField `warning`. */
  warning?: boolean;
};

export type InputProps = InputOwnProps &
  (
    | ({ multiline?: false } & Omit<ComponentProps<'input'>, 'size'>)
    | ({
        /** `true`: at least 3 lines, resizable. `"auto"`: grows with the text from 1 to 10 lines. */
        multiline: true | 'auto';
      } & ComponentProps<'textarea'>)
  );

/**
 * A text field, single-line or multi-line, with optional icon and addon. Native attributes go to
 * the input; `className` goes to the frame (width and placement from outside).
 */
export function Input(props: InputProps) {
  const { size, icon, addon, invalid, warning, className } = props;
  const field = useFormFieldControl({ ...props, invalid, warning, size });
  const readOnly = props.readOnly === true;
  const state = field.disabled
    ? 'disabled'
    : field.invalid
      ? 'error'
      : field.warning
        ? 'warning'
        : readOnly
          ? 'readonly'
          : 'default';
  const multiline = props.multiline;
  const auto = multiline === 'auto';

  const frame = cn(
    fieldFrame({ size: field.size, state }),
    multiline && 'h-auto items-stretch py-2',
    auto && field.size === 'sm' && 'py-1.5',
    className,
  );
  const control = cn(
    fieldControl,
    multiline && 'resize-y',
    auto && 'min-h-5 max-h-field-lines field-sizing-content resize-none overflow-y-auto',
    !multiline && 'h-full',
  );

  const common = {
    id: field.id,
    'aria-describedby': field.describedBy,
    'aria-invalid': field.invalid ? true : undefined,
    required: field.required,
    disabled: field.disabled,
  };

  return (
    <div className={frame}>
      {icon ? <Icon icon={icon} className={fieldIcon} /> : null}
      {props.multiline ? (
        <textarea rows={auto ? 1 : 3} {...omitOwn(props)} {...common} className={control} />
      ) : (
        <input {...omitOwn(props)} {...common} className={control} />
      )}
      {addon ? (
        <span className={cn(fieldAddon, field.disabled && 'text-disabled')}>{addon}</span>
      ) : null}
    </div>
  );
}

/** Own props and the ones `common` sets are not passed on twice. */
function omitOwn<P extends InputProps>(props: P) {
  const {
    size: _size,
    icon: _icon,
    addon: _addon,
    invalid: _invalid,
    warning: _warning,
    className: _className,
    multiline: _multiline,
    ...rest
  } = props;
  return rest;
}
