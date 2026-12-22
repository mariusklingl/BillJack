import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { FormField, FormFieldGroup } from '../../primitives/FormField/index.ts';
import { Select, type SelectOption } from '../../primitives/Select/index.ts';
import { columnMapperText } from './ColumnMapper.messages.ts';

// ColumnMapper ties the columns of an uploaded table file to the fields an import needs: per
// target field one Select over the file's columns, the required mark, an example value from the
// first lines of the file and an error. It knows nothing of what is imported (bank lines,
// contacts …): fields, columns and samples come from the caller. Each column fills one field:
// choosing a column that another field holds moves it there.

/** Value for "no column" – Radix Select takes no empty string as a value. */
const NONE = 'none';
const EXAMPLE_MAX = 40;

export type ColumnMapperField = {
  /** Stable key of the target field; the key in `value` and `errors`. */
  key: string;
  label: string;
  /** Asterisk; there is no "nicht zugeordnet" option. */
  required?: boolean;
  /** One or more columns, in order (a text spread over several columns). */
  multiple?: boolean;
};

/** Target field key → chosen columns (indexes into `columns`); a single field holds 0 or 1. */
export type ColumnMapperValue = Readonly<Record<string, readonly number[]>>;

export type ColumnMapperProps = Omit<ComponentProps<'div'>, 'onChange' | 'children'> & {
  /** The header cells of the file, in file order. */
  columns: readonly string[];
  fields: readonly ColumnMapperField[];
  value: ColumnMapperValue;
  onChange: (value: Record<string, number[]>) => void;
  /** The first lines of the file (cells in file order) – the example values come from here. */
  samples?: readonly (readonly string[])[];
  /** Field key → error text. */
  errors?: Readonly<Record<string, string | undefined>>;
  disabled?: boolean;
};

const shorten = (text: string): string =>
  text.length > EXAMPLE_MAX ? `${text.slice(0, EXAMPLE_MAX - 1)}…` : text;

/** The first non-empty value of a column in the samples. */
function sampleOf(samples: readonly (readonly string[])[], column: number): string | null {
  for (const sample of samples) {
    const cell = (sample[column] ?? '').trim();
    if (cell !== '') return cell;
  }
  return null;
}

export function ColumnMapper({
  columns,
  fields,
  value,
  onChange,
  samples = [],
  errors = {},
  disabled = false,
  className,
  ...rest
}: ColumnMapperProps) {
  const holder = new Map<number, ColumnMapperField>();
  for (const field of fields) {
    for (const column of value[field.key] ?? []) holder.set(column, field);
  }

  const columnName = (index: number): string => {
    const name = (columns[index] ?? '').trim();
    return name === '' ? columnMapperText('unnamed', { number: index + 1 }) : name;
  };

  const optionsFor = (field: ColumnMapperField, withNone: boolean): SelectOption[] => [
    ...(withNone ? [{ value: NONE, label: columnMapperText('none') }] : []),
    ...columns.map((_, index): SelectOption => {
      const other = holder.get(index);
      const sample = sampleOf(samples, index);
      const meta =
        other && other.key !== field.key
          ? columnMapperText('usedBy', { label: other.label })
          : sample === null
            ? undefined
            : shorten(sample);
      return { value: String(index), label: columnName(index), ...(meta ? { meta } : {}) };
    }),
  ];

  /** Sets the columns of one field; a column taken from another field leaves that field. */
  const change = (key: string, chosen: readonly number[]) => {
    const next: Record<string, number[]> = {};
    for (const field of fields) {
      next[field.key] = (value[field.key] ?? []).filter((column) => !chosen.includes(column));
    }
    next[key] = [...new Set(chosen)];
    onChange(next);
  };

  const example = (chosen: readonly number[]): string | undefined => {
    if (chosen.length === 0 || samples.length === 0) return undefined;
    const parts = chosen
      .map((column) => sampleOf(samples, column))
      .filter((part): part is string => part !== null);
    return parts.length === 0
      ? columnMapperText('exampleEmpty')
      : columnMapperText('example', { value: shorten(parts.join(' ')) });
  };

  return (
    <div
      role="group"
      {...rest}
      className={cn('grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2', className)}
    >
      {fields.map((field) => {
        const chosen = value[field.key] ?? [];
        const error = errors[field.key];
        if (field.multiple) {
          return (
            <FormFieldGroup
              key={field.key}
              label={field.label}
              required={field.required}
              hint={example(chosen)}
              {...(error ? { error } : {})}
            >
              {[...chosen, null].map((column, position) => (
                <Select
                  key={column === null ? 'more' : `column-${String(column)}`}
                  aria-label={columnMapperText('columnOf', {
                    label: field.label,
                    number: position + 1,
                  })}
                  value={column === null ? '' : String(column)}
                  placeholder={columnMapperText(column === null ? 'more' : 'choose')}
                  options={optionsFor(field, column !== null)}
                  invalid={error !== undefined && error !== ''}
                  disabled={disabled}
                  onValueChange={(picked) => {
                    const rest = chosen.filter((_, index) => index !== position);
                    if (picked === NONE) change(field.key, rest);
                    else {
                      const next = [...chosen];
                      next[position] = Number(picked);
                      change(field.key, next);
                    }
                  }}
                />
              ))}
            </FormFieldGroup>
          );
        }
        const column = chosen[0];
        return (
          <FormField
            key={field.key}
            label={field.label}
            required={field.required}
            hint={example(chosen)}
            {...(error ? { error } : {})}
            disabled={disabled}
          >
            <Select
              value={column === undefined ? '' : String(column)}
              placeholder={columnMapperText('choose')}
              options={optionsFor(field, !field.required)}
              onValueChange={(picked) => {
                change(field.key, picked === NONE ? [] : [Number(picked)]);
              }}
            />
          </FormField>
        );
      })}
    </div>
  );
}
