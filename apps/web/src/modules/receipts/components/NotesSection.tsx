// Tags and a note – only for the person, never on a document.
import { FormField, Input } from '../../../ui/index.ts';
import type { FieldErrors, FormState } from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';
import { noteProps, notesFor } from './notes.tsx';

type Props = {
  form: FormState;
  errors: FieldErrors;
  disabled: boolean;
  onChange: (patch: Partial<FormState>) => void;
};

export function NotesSection({ form, errors, disabled, onChange }: Props) {
  return (
    <section aria-label={receiptText('notes')} className="flex flex-col gap-4">
      <FormField
        data-field="tags"
        label={receiptText('tags')}
        hint={receiptText('tagsHint')}
        disabled={disabled}
        {...noteProps(notesFor('tags', errors, []))}
      >
        <Input
          value={form.tagsText}
          onChange={(event) => {
            onChange({ tagsText: event.target.value });
          }}
        />
      </FormField>
      <FormField
        data-field="notes"
        label={receiptText('notes')}
        hint={receiptText('notesHint')}
        disabled={disabled}
      >
        <Input
          multiline
          rows={3}
          maxLength={2000}
          value={form.notes}
          onChange={(event) => {
            onChange({ notes: event.target.value });
          }}
        />
      </FormField>
    </section>
  );
}
