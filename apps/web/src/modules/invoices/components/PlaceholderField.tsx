// A text of the invoice with a menu of placeholders that inserts at the caret. Tax statements
// (R-KU-08) and unknown placeholders are reported at the field while typing, with the place.
import { INVOICE_PLACEHOLDER_KEYS, findPlaceholders, findTaxStatements } from '@billjack/domain';
import { Braces } from 'lucide-react';
import { useRef } from 'react';
import { Button, FormField, Input, Menu } from '../../../ui/index.ts';
import { invoiceText } from '../invoices.messages.ts';
import { PLACEHOLDER_LABELS } from '../placeholder-labels.ts';

/** Problems of a text the check would refuse: the first of each kind, with where it stands. */
export function textProblems(text: string, withPlaceholders: boolean): string[] {
  const problems: string[] = [];
  const [statement] = findTaxStatements(text);
  if (statement) {
    const line = text.slice(0, statement.index).split('\n').length;
    problems.push(
      `${invoiceText('taxStatementTitle', { line, excerpt: statement.excerpt })} ${invoiceText('taxStatementText')}`,
    );
  }
  if (withPlaceholders) {
    const allowed: ReadonlySet<string> = new Set(INVOICE_PLACEHOLDER_KEYS);
    const unknown = findPlaceholders(text).filter((found) => !allowed.has(found.key));
    if (unknown[0]) {
      problems.push(invoiceText('unknownPlaceholder', { excerpt: `{{${unknown[0].key}}}` }));
    }
  }
  return problems;
}

type Props = {
  /** The path of the contract; the dialog of finalizing jumps to it. */
  path: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** One line (subject) or several (texts). */
  multiline: boolean;
  /** The menu only where placeholders are resolved: header and footer. */
  placeholders: boolean;
  required?: boolean;
  disabled?: boolean;
  error?: string | undefined;
};

// UI-CANDIDATE: a text field with a placeholder menu that inserts at the caret (also in settings).
export function PlaceholderField({
  path,
  label,
  value,
  onChange,
  multiline,
  placeholders,
  required = false,
  disabled = false,
  error,
}: Props) {
  const field = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const problems = error ? [error] : textProblems(value, placeholders);

  const insert = (key: string) => {
    const element = field.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? start;
    const token = `{{${key}}}`;
    onChange(`${value.slice(0, start)}${token}${value.slice(end)}`);
    const caret = start + token.length;
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(caret, caret);
    });
  };

  return (
    <FormField
      data-field={path}
      label={label}
      required={required}
      disabled={disabled}
      error={problems[0]}
      aside={
        placeholders && !disabled ? (
          <Menu
            trigger={
              <Button variant="link" size="sm" icon={Braces}>
                {invoiceText('placeholderMenu')}
              </Button>
            }
          >
            {INVOICE_PLACEHOLDER_KEYS.map((key) => (
              <Menu.Item
                key={key}
                aria-label={invoiceText('placeholderInsert', {
                  name: PLACEHOLDER_LABELS[key] ?? key,
                })}
                onSelect={() => {
                  insert(key);
                }}
              >
                {PLACEHOLDER_LABELS[key] ?? key}
              </Menu.Item>
            ))}
          </Menu>
        ) : undefined
      }
    >
      {multiline ? (
        <Input
          multiline="auto"
          ref={(element: HTMLTextAreaElement | null) => {
            field.current = element;
          }}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      ) : (
        <Input
          ref={(element: HTMLInputElement | null) => {
            field.current = element;
          }}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      )}
    </FormField>
  );
}
