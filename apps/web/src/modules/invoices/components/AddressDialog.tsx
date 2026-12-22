// The address as the invoice prints it – a copy of the contact's (INV-03). Changing it here never
// changes the contact.
import type { DocumentRecipient } from '@billjack/contracts';
import { useState } from 'react';
import { Dialog, DialogContent, DialogFooter, FormField, Input } from '../../../ui/index.ts';
import { invoiceText } from '../invoices.messages.ts';

const empty: DocumentRecipient = {
  name: '',
  contactPerson: null,
  addressLines: [],
  country: null,
  vatId: null,
  number: null,
};

type Props = {
  recipient: DocumentRecipient | null;
  onApply: (recipient: DocumentRecipient) => void;
  onClose: () => void;
};

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export function AddressDialog({ recipient, onApply, onClose }: Props) {
  const start = recipient ?? empty;
  const [name, setName] = useState(start.name);
  const [person, setPerson] = useState(start.contactPerson ?? '');
  const [lines, setLines] = useState(start.addressLines.join('\n'));
  const [country, setCountry] = useState(start.country ?? '');
  const [vatId, setVatId] = useState(start.vatId ?? '');
  const [number, setNumber] = useState(start.number ?? '');
  const [submitted, setSubmitted] = useState(false);

  const lineList = lines
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const countryError =
    country.trim() !== '' && !/^[A-Za-z]{2}$/.test(country.trim())
      ? invoiceText('addressCountryInvalid')
      : undefined;
  const linesError = lineList.length > 5 ? invoiceText('addressLinesTooMany') : undefined;
  const invalid = countryError !== undefined || linesError !== undefined;

  const apply = () => {
    setSubmitted(true);
    if (invalid) return;
    onApply({
      name: name.trim(),
      contactPerson: orNull(person),
      addressLines: lineList,
      country: orNull(country)?.toUpperCase() ?? null,
      vatId: orNull(vatId)?.toUpperCase() ?? null,
      number: orNull(number),
    });
    onClose();
  };

  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        title={invoiceText('addressTitle')}
        description={invoiceText('addressHint')}
        footer={
          <DialogFooter
            confirm={{ label: invoiceText('addressApply'), shortcut: '⌘↵', onClick: apply }}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <FormField label={invoiceText('addressName')}>
            <Input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </FormField>
          <FormField label={invoiceText('addressPerson')}>
            <Input
              value={person}
              onChange={(event) => {
                setPerson(event.target.value);
              }}
            />
          </FormField>
          <FormField label={invoiceText('addressLines')} error={submitted ? linesError : undefined}>
            <Input
              multiline
              rows={4}
              value={lines}
              onChange={(event) => {
                setLines(event.target.value);
              }}
            />
          </FormField>
          <FormField
            label={invoiceText('addressCountry')}
            error={submitted ? countryError : undefined}
          >
            <Input
              maxLength={2}
              value={country}
              onChange={(event) => {
                setCountry(event.target.value);
              }}
            />
          </FormField>
          <FormField label={invoiceText('addressVatId')}>
            <Input
              value={vatId}
              onChange={(event) => {
                setVatId(event.target.value);
              }}
            />
          </FormField>
          <FormField label={invoiceText('addressNumber')}>
            <Input
              value={number}
              onChange={(event) => {
                setNumber(event.target.value);
              }}
            />
          </FormField>
        </div>
      </DialogContent>
    </Dialog>
  );
}
