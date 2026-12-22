// Subject, header text and footer text (INV-06). Placeholders are resolved on the sheet and when
// finalizing; tax statements and unknown placeholders are reported at the field.
import type { FormState } from '../editor-state.ts';
import { invoiceText } from '../invoices.messages.ts';
import { PlaceholderField } from './PlaceholderField.tsx';

type Props = {
  form: FormState;
  disabled: boolean;
  onChange: (patch: Partial<FormState>) => void;
};

/** Subject and header text, above the items. */
export function TextsSection({ form, disabled, onChange }: Props) {
  return (
    <section aria-labelledby="invoice-texts" className="flex flex-col gap-4">
      <h2 id="invoice-texts" className="text-section m-0">
        {invoiceText('sectionTexts')}
      </h2>
      <PlaceholderField
        path="subject"
        label={invoiceText('fieldSubject')}
        value={form.subject}
        multiline={false}
        placeholders={false}
        required
        disabled={disabled}
        onChange={(subject) => {
          onChange({ subject });
        }}
      />
      <PlaceholderField
        path="headerText"
        label={invoiceText('fieldHeader')}
        value={form.headerText}
        multiline
        placeholders
        disabled={disabled}
        onChange={(headerText) => {
          onChange({ headerText });
        }}
      />
    </section>
  );
}

/** The footer text, under the items. */
export function FooterSection({ form, disabled, onChange }: Props) {
  return (
    <section aria-labelledby="invoice-footer" className="flex flex-col gap-4">
      <h2 id="invoice-footer" className="text-section m-0">
        {invoiceText('sectionFooter')}
      </h2>
      <PlaceholderField
        path="footerText"
        label={invoiceText('fieldFooter')}
        value={form.footerText}
        multiline
        placeholders
        disabled={disabled}
        onChange={(footerText) => {
          onChange({ footerText });
        }}
      />
    </section>
  );
}
