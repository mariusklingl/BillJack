// Create and edit a contact in a sheet (SCR-62). The form lives only while the sheet is open.
import type { Contact } from '@billjack/contracts';
import { useState } from 'react';
import { isApiError } from '../../../api/index.ts';
import {
  apiErrorNotice,
  applyApiError,
  FormBanner,
  useApiForm,
  type ErrorNotice,
} from '../../../forms/index.ts';
import { Banner, Button, Sheet, SheetClose, SheetContent, toast } from '../../../ui/index.ts';
import { useSaveContact } from '../api.ts';
import {
  contactFormSchema,
  defaultValues,
  toRequest,
  type ContactFormValues,
} from '../contact-form.ts';
import { contactText } from '../contacts.messages.ts';
import { ContactFormFields } from './ContactFormFields.tsx';

const FORM_ID = 'contact-form';

const KNOWN_FIELDS = [
  'lastName',
  'organizationName',
  'number',
  'paymentTermDays',
  'vatId',
] as const satisfies readonly (keyof ContactFormValues)[];

export type ContactSheetProps = {
  /** The contact to edit; without it a new one is created. */
  contact?: Contact | undefined;
  /** Prefills the name of a new organization (from a search without a hit). */
  initialName?: string | undefined;
  onClose: () => void;
  onSaved?: ((contact: Contact) => void) | undefined;
};

export function ContactSheet({ contact, initialName, onClose, onSaved }: ContactSheetProps) {
  const form = useApiForm(contactFormSchema, defaultValues(contact, initialName));
  const save = useSaveContact(contact?.id ?? null);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  // Field problems found before sending: the first field takes the focus, so no focus jump here.
  const [summary, setSummary] = useState<string | null>(null);

  const onValid = async (values: ContactFormValues) => {
    setNotice(null);
    setSummary(null);
    try {
      const saved = await save.mutateAsync(toRequest(values, contact ? 'update' : 'create'));
      toast({
        tone: 'positive',
        title: contactText(contact ? 'saved' : 'created'),
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'CONTACT_NUMBER_TAKEN') {
        form.setError('number', { type: 'server', message: contactText('numberTaken') });
        form.setFocus('number');
        return;
      }
      if (isApiError(error) && error.code === 'CONTACT_PARENT_INVALID') {
        form.setError('parentOrganizationId', {
          type: 'server',
          message: contactText('parentInvalid'),
        });
        return;
      }
      setNotice(applyApiError(form, error, KNOWN_FIELDS) ?? apiErrorNotice(error));
    }
  };

  const onInvalid = () => {
    const count = Object.keys(form.formState.errors).length;
    setNotice(null);
    setSummary(contactText('formErrors', { count: Math.max(count, 1) }));
  };

  const submitting = form.formState.isSubmitting;
  const title = contact ? contactText('sheetEditTitle') : contactText('sheetCreateTitle');
  const meta = contact
    ? contactText('sheetEditMeta', {
        number: contact.number ?? contactText('detailNoNumber'),
        name: contact.displayName,
      })
    : undefined;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        title={title}
        meta={meta}
        footer={
          <>
            <SheetClose asChild>
              <Button variant="secondary" disabled={submitting}>
                {contactText('cancel')}
              </Button>
            </SheetClose>
            <Button
              variant="primary"
              type="submit"
              form={FORM_ID}
              shortcut="⌘↵"
              loading={submitting}
              data-sheet-main
            >
              {contact ? contactText('save') : contactText('createSubmit')}
            </Button>
          </>
        }
      >
        <form
          id={FORM_ID}
          noValidate
          className="m-0 flex flex-col"
          onSubmit={(event) => {
            void form.handleSubmit(onValid, onInvalid)(event);
          }}
        >
          {summary ? <Banner variant="inline" tone="critical" title={summary} /> : null}
          <FormBanner notice={notice} />
          <ContactFormFields form={form} contact={contact} />
        </form>
      </SheetContent>
    </Sheet>
  );
}
