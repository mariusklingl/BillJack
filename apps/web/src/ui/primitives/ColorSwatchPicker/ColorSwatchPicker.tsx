import { Check } from 'lucide-react';
import { useId, useState, type ChangeEvent, type ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldAddon, fieldControl, fieldFrame } from '../../lib/field.ts';
import { FormField } from '../FormField/FormField.tsx';
import { useFormFieldControl } from '../FormField/field-context.ts';
import { contrastOnPaper, formatRatio, HASH, readHexDigits, toColor } from './color.ts';
import { swatchText } from './ColorSwatchPicker.messages.ts';
import { DOC_SWATCHES, type ColorSwatch } from './swatches.ts';

// The accent colour of the document template: eight fixed swatches or an own hex value, with a
// contrast warning against the white paper. A swatch is a real radio (shared `name`): Tab enters
// the group, the arrow keys choose.
// Measures: components/ColorSwatchPicker/styles.css – swatch size-control-sm square, radius-control,
// hairline `line-strong`, gap space-2; chosen: 2 px ring `text` + tick in `doc-paper`; focus: ring
// outside of the chosen ring; preview in the hex field size-icon-lg, radius-badge; hex field at
// most size-field-min wide; group gap space-3.
//
// Colour as content: a colour from user data reaches the screen only through the custom property
// `--swatch` of the swatch / preview (never for the app itself).

export type ColorSwatchPickerProps = Omit<
  ComponentProps<'fieldset'>,
  'value' | 'defaultValue' | 'onChange' | 'children'
> & {
  /** `#RRGGBB`. */
  value?: string;
  defaultValue?: string;
  /** Called with a valid `#RRGGBB` only – when a swatch is chosen or six valid digits are typed. */
  onValueChange?: (value: string) => void;
  /** The fixed set. Default: the eight document colours. */
  swatches?: readonly ColorSwatch[];
  /** Offers the field "Eigene Farbe". */
  allowCustom?: boolean;
  /** Minimum contrast against the paper; below it the field shows a warning (saving stays possible). */
  minContrast?: number;
  /** Legend. */
  label?: string;
  /** Shows the format error at once (otherwise: after leaving the hex field with a wrong value). */
  invalid?: boolean;
};

function swatchColor(swatch: ColorSwatch): string {
  return swatch.token ? `var(--${swatch.token})` : swatch.value;
}

export function ColorSwatchPicker({
  value,
  defaultValue = DOC_SWATCHES[0]?.value ?? '',
  onValueChange,
  swatches = DOC_SWATCHES,
  allowCustom = true,
  minContrast = 4.5,
  label = swatchText('label'),
  invalid: forcedInvalid = false,
  disabled,
  className,
  ...rest
}: ColorSwatchPickerProps) {
  const group = useId();
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const digits = readHexDigits(current);
  const [draft, setDraft] = useState<string | null>(() =>
    readHexDigits(current) === null ? current.replace(HASH, '').slice(0, 6) : null,
  );
  const [touched, setTouched] = useState(false);

  function choose(next: string) {
    setInner(next);
    setDraft(null);
    setTouched(false);
    onValueChange?.(next);
  }

  function onType(event: ChangeEvent<HTMLInputElement>) {
    const text = event.target.value.replace(HASH, '').slice(0, 6).toUpperCase();
    setDraft(text);
    const typed = readHexDigits(text);
    if (typed) {
      setInner(toColor(typed));
      onValueChange?.(toColor(typed));
    }
  }

  const shown = draft ?? digits ?? '';
  const shownDigits = readHexDigits(shown);
  const invalid = forcedInvalid || (touched && shown !== '' && shownDigits === null);
  const ratio = shownDigits ? contrastOnPaper(shownDigits) : null;
  const low = ratio !== null && ratio < minContrast;
  const previewColor = shownDigits ? toColor(shownDigits) : digits ? toColor(digits) : undefined;

  return (
    <fieldset
      {...rest}
      disabled={disabled}
      className={cn('m-0 flex min-w-0 flex-col gap-3 border-0 p-0', className)}
    >
      <legend className="mb-3 p-0 text-meta-strong text-default">{label}</legend>
      <div role="radiogroup" aria-label={swatchText('presets')} className="flex flex-wrap gap-2">
        {swatches.map((swatch) => (
          <label
            key={swatch.value}
            title={swatch.name}
            style={{ '--swatch': swatchColor(swatch) }}
            className="group relative inline-flex size-control-sm flex-none cursor-pointer has-disabled:cursor-not-allowed"
          >
            <input
              {...swatch.inputProps}
              type="radio"
              name={group}
              value={swatch.value}
              checked={current.toUpperCase() === swatch.value.toUpperCase()}
              onChange={() => {
                choose(swatch.value);
              }}
              className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none flex size-full items-center justify-center rounded-control border-hairline border-line-strong bg-(--swatch) text-doc-paper',
                'transition-shadow duration-hover ease-move',
                'group-hover:ring-1 group-hover:ring-text-muted peer-data-[force~=hover]:ring-1 peer-data-[force~=hover]:ring-text-muted',
                'peer-checked:ring-2 peer-checked:ring-text',
                'peer-focus-visible:focus-ring peer-focus-visible:outline-offset-4 peer-data-[force~=focus]:focus-ring peer-data-[force~=focus]:outline-offset-4',
                '[&>svg]:invisible peer-checked:[&>svg]:visible',
              )}
            >
              <Check aria-hidden="true" strokeWidth={2.5} className="size-icon" />
            </span>
            <span className="sr-only">{swatch.name}</span>
          </label>
        ))}
      </div>
      {allowCustom ? (
        <FormField
          label={swatchText('custom')}
          {...(invalid
            ? { error: swatchText('invalid') }
            : low && ratio !== null
              ? {
                  warning: swatchText('contrastLow', {
                    ratio: formatRatio(ratio),
                    min: formatRatio(minContrast),
                  }),
                }
              : ratio !== null
                ? { hint: swatchText('contrastGood', { ratio: formatRatio(ratio) }) }
                : {})}
          disabled={disabled === true}
        >
          <HexField
            value={shown}
            previewColor={previewColor}
            onChange={onType}
            onBlur={() => {
              setTouched(true);
            }}
          />
        </FormField>
      ) : null}
    </fieldset>
  );
}

function HexField({
  value,
  previewColor,
  onChange,
  onBlur,
}: {
  value: string;
  previewColor: string | undefined;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onBlur: () => void;
}) {
  const field = useFormFieldControl({});
  const state = field.disabled
    ? 'disabled'
    : field.invalid
      ? 'error'
      : field.warning
        ? 'warning'
        : 'default';
  return (
    <div className={cn(fieldFrame({ size: field.size, state }), 'max-w-field-min')}>
      <span
        aria-hidden="true"
        style={{ '--swatch': previewColor ?? 'var(--color-doc-accent)' }}
        className="size-icon-lg flex-none rounded-badge border-hairline border-line-strong bg-(--swatch)"
      />
      <span className={fieldAddon}>{HASH}</span>
      <input
        id={field.id}
        type="text"
        inputMode="text"
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        value={value}
        disabled={field.disabled}
        aria-describedby={field.describedBy}
        aria-invalid={field.invalid ? true : undefined}
        onChange={onChange}
        onBlur={onBlur}
        className={fieldControl}
      />
    </div>
  );
}
