// Recipient and place of supply (INV-03, INV-24, R-KU-10).
import {
  PLACE_OF_SUPPLY_NOTICES,
  type DocumentRecipient,
  type PlaceOfSupply,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApiClient } from '../../../api/index.ts';
import { Button, Combobox, FormField, Input, Select } from '../../../ui/index.ts';
import { contactSearchOptions } from '../api.ts';
import { invoiceText } from '../invoices.messages.ts';
import { AddressDialog } from './AddressDialog.tsx';

type Props = {
  contactId: string | null;
  recipient: DocumentRecipient | null;
  placeOfSupply: PlaceOfSupply;
  /** What the contact suggested for the place of supply, once it is picked. */
  suggestedPlace: PlaceOfSupply | null;
  disabled: boolean;
  onPickContact: (contactId: string) => void;
  onCreateContact: (text: string) => void;
  onRecipientChange: (recipient: DocumentRecipient) => void;
  onPlaceChange: (place: PlaceOfSupply) => void;
};

const PLACE_LABEL = { DE: 'placeDE', EU_B2B: 'placeEU', NON_EU_B2B: 'placeNonEU' } as const;
const PLACES: readonly PlaceOfSupply[] = ['DE', 'EU_B2B', 'NON_EU_B2B'];

export function RecipientSection({
  contactId,
  recipient,
  placeOfSupply,
  suggestedPlace,
  disabled,
  onPickContact,
  onCreateContact,
  onRecipientChange,
  onPlaceChange,
}: Props) {
  const client = useApiClient();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const contacts = useQuery(contactSearchOptions(client, text));

  const found = (contacts.data?.items ?? []).map((contact) => ({
    value: contact.id,
    label: contact.displayName,
    ...(contact.number ? { meta: contact.number } : {}),
  }));
  const options =
    contactId !== null && !found.some((option) => option.value === contactId)
      ? [{ value: contactId, label: recipient?.name || '…' }, ...found]
      : found;

  const facts = recipient
    ? [
        recipient.contactPerson,
        ...recipient.addressLines,
        recipient.number ? `Kundennr. ${recipient.number}` : null,
      ]
        .filter((part): part is string => part !== null && part !== '')
        .join(' · ')
    : '';

  const notice = placeOfSupply === 'DE' ? null : PLACE_OF_SUPPLY_NOTICES[placeOfSupply];

  return (
    <section aria-labelledby="invoice-recipient" className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="invoice-recipient" className="text-section m-0">
          {invoiceText('sectionRecipient')}
        </h2>
        {disabled || contactId === null ? null : (
          <Button
            variant="link"
            data-field="recipient"
            onClick={() => {
              setEditing(true);
            }}
          >
            {invoiceText('addressEdit')}
          </Button>
        )}
      </div>

      <FormField
        data-field="contactId"
        label={invoiceText('fieldContact')}
        disabled={disabled}
        hint={facts || undefined}
      >
        <Combobox
          placeholder={invoiceText('contactPlaceholder')}
          options={options}
          value={contactId}
          loading={contacts.isFetching}
          emptyText={(query) => invoiceText('contactNoHit', { query })}
          onSearch={setText}
          onValueChange={onPickContact}
          {...(disabled
            ? {}
            : {
                onCreate: (typed: string) => {
                  onCreateContact(typed);
                },
              })}
        />
      </FormField>

      <FormField
        data-field="placeOfSupply"
        label={invoiceText('placeLabel')}
        disabled={disabled}
        hint={
          <>
            {suggestedPlace && suggestedPlace !== placeOfSupply
              ? `${invoiceText('placeHintSuggested', { place: invoiceText(PLACE_LABEL[suggestedPlace]) })} `
              : null}
            {notice ? invoiceText('placeNoticeOnSheet', { notice }) : invoiceText('placeNoticeDE')}
          </>
        }
      >
        <Select
          value={placeOfSupply}
          options={PLACES.map((place) => ({
            value: place,
            label: invoiceText(PLACE_LABEL[place]),
          }))}
          onValueChange={(value) => {
            const place = PLACES.find((candidate) => candidate === value);
            if (place) onPlaceChange(place);
          }}
        />
      </FormField>

      {placeOfSupply === 'EU_B2B' ? (
        <FormField
          data-field="recipient.vatId"
          label={invoiceText('placeVatId')}
          hint={invoiceText('placeVatIdHint')}
          disabled={disabled || recipient === null}
        >
          <Input
            value={recipient?.vatId ?? ''}
            onChange={(event) => {
              if (recipient === null) return;
              const value = event.target.value.trim().toUpperCase();
              onRecipientChange({ ...recipient, vatId: value === '' ? null : value });
            }}
          />
        </FormField>
      ) : null}

      {editing ? (
        <AddressDialog
          recipient={recipient}
          onApply={onRecipientChange}
          onClose={() => {
            setEditing(false);
          }}
        />
      ) : null}
    </section>
  );
}
