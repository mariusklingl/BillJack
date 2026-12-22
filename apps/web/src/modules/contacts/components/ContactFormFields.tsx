// The fields of the contact form, section by section (SCR-62). Composed only of library blocks.
import { CONTACT_ROLES, type Contact } from '@billjack/contracts';
import { contactGreeting } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Controller, useFieldArray, useWatch, type UseFormReturn } from 'react-hook-form';
import { useApiClient } from '../../../api/index.ts';
import {
  Button,
  Checkbox,
  Combobox,
  FormField,
  FormSection,
  IconButton,
  Input,
  SegmentedControl,
  Select,
} from '../../../ui/index.ts';
import { organizationSearchOptions } from '../api.ts';
import {
  emptyAddress,
  emptyChannel,
  ROLE_MESSAGE,
  type ContactFormValues,
} from '../contact-form.ts';
import { contactText } from '../contacts.messages.ts';

type Form = UseFormReturn<ContactFormValues>;

const NO_PARENT = '__none__';

export function ContactFormFields({
  form,
  contact,
}: {
  form: Form;
  /** The contact being edited; `undefined` when creating. */
  contact?: Contact | undefined;
}) {
  return (
    <>
      <KindSection form={form} />
      <MasterSection form={form} contact={contact} />
      <AddressSection form={form} />
      <ChannelSection form={form} />
      <TaxSection form={form} />
      <TermsSection form={form} />
      <BankSection form={form} />
      <NotesSection form={form} />
      <CustomSection form={form} />
    </>
  );
}

function KindSection({ form }: { form: Form }) {
  return (
    <FormSection title={contactText('sectionKind')} aside={contactText('requiredHint')}>
      <Controller
        control={form.control}
        name="kind"
        render={({ field }) => (
          <SegmentedControl
            aria-label={contactText('kindLabel')}
            value={field.value}
            onValueChange={field.onChange}
            items={[
              { value: 'organization', label: contactText('kindOrganization') },
              { value: 'person', label: contactText('kindPerson') },
            ]}
          />
        )}
      />
    </FormSection>
  );
}

function MasterSection({ form, contact }: { form: Form; contact: Contact | undefined }) {
  const { errors } = form.formState;
  const values = useWatch({ control: form.control });
  const person = values.kind === 'person';
  const greeting = contactGreeting({
    kind: values.kind ?? 'organization',
    salutation: values.salutation === '' ? null : (values.salutation ?? null),
    title: values.title ?? null,
    firstName: values.firstName?.trim() || null,
    lastName: values.lastName?.trim() || null,
    organizationName: values.organizationName?.trim() || null,
    formOfAddress: values.formOfAddress ?? 'formal',
  });
  return (
    <FormSection title={contactText('sectionMaster')} columns="2">
      {person ? (
        <>
          <FormField label={contactText('salutationLabel')} className="col-span-full">
            <Controller
              control={form.control}
              name="salutation"
              render={({ field }) => (
                <SegmentedControl
                  aria-label={contactText('salutationLabel')}
                  value={field.value}
                  onValueChange={field.onChange}
                  items={[
                    { value: '', label: contactText('salutationNone') },
                    { value: 'mr', label: contactText('salutationMr') },
                    { value: 'ms', label: contactText('salutationMs') },
                  ]}
                />
              )}
            />
          </FormField>
          <FormField label={contactText('titleLabel')} error={errors.title?.message}>
            <Input autoComplete="honorific-prefix" {...form.register('title')} />
          </FormField>
          <FormField label={contactText('firstNameLabel')} error={errors.firstName?.message}>
            <Input autoComplete="given-name" {...form.register('firstName')} />
          </FormField>
          <FormField
            label={contactText('lastNameLabel')}
            required
            error={errors.lastName?.message}
            className="col-span-full"
          >
            <Input autoComplete="family-name" {...form.register('lastName')} />
          </FormField>
          <ParentField form={form} contact={contact} />
          <FormField label={contactText('positionLabel')} error={errors.position?.message}>
            <Input {...form.register('position')} />
          </FormField>
        </>
      ) : (
        <FormField
          label={contactText('organizationNameLabel')}
          required
          error={errors.organizationName?.message}
          className="col-span-full"
        >
          <Input autoComplete="organization" {...form.register('organizationName')} />
        </FormField>
      )}
      <FormField label={contactText('nameAdditionLabel')} className="col-span-full">
        <Input {...form.register('nameAddition')} />
      </FormField>
      <FormField
        label={contactText('formOfAddressLabel')}
        hint={`${contactText('formOfAddressHint')} ${contactText('greetingPreview', { greeting })}`}
        className="col-span-full"
      >
        <Controller
          control={form.control}
          name="formOfAddress"
          render={({ field }) => (
            <SegmentedControl
              aria-label={contactText('formOfAddressLabel')}
              value={field.value}
              onValueChange={field.onChange}
              items={[
                { value: 'formal', label: contactText('formalOption') },
                { value: 'informal', label: contactText('informalOption') },
              ]}
            />
          )}
        />
      </FormField>
      <fieldset className="col-span-full m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="text-meta-strong p-0 text-default">{contactText('rolesLabel')}</legend>
        <Controller
          control={form.control}
          name="roles"
          render={({ field }) => (
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {CONTACT_ROLES.map((role) => (
                <Checkbox
                  key={role}
                  label={contactText(ROLE_MESSAGE[role])}
                  checked={field.value.includes(role)}
                  onCheckedChange={(checked) => {
                    field.onChange(
                      checked
                        ? [...field.value.filter((r) => r !== role), role]
                        : field.value.filter((r) => r !== role),
                    );
                  }}
                />
              ))}
            </div>
          )}
        />
      </fieldset>
      <FormField
        label={contactText('numberLabel')}
        hint={contact ? contactText('numberHintEdit') : contactText('numberHintCreate')}
        error={errors.number?.message}
        className="col-span-full"
      >
        <Input {...form.register('number')} />
      </FormField>
    </FormSection>
  );
}

/** The organization a person belongs to: found by typing, searched on the server. */
function ParentField({ form, contact }: { form: Form; contact: Contact | undefined }) {
  const client = useApiClient();
  const [text, setText] = useState('');
  const search = useQuery(organizationSearchOptions(client, text));
  const { errors } = form.formState;
  const self = contact?.id;
  return (
    <Controller
      control={form.control}
      name="parentOrganizationId"
      render={({ field }) => {
        const options = [
          { value: NO_PARENT, label: contactText('parentNone') },
          ...(contact?.parentOrganization
            ? [
                {
                  value: contact.parentOrganization.id,
                  label: contact.parentOrganization.displayName,
                },
              ]
            : []),
          ...(search.data?.items ?? [])
            .filter((item) => item.id !== self && item.id !== contact?.parentOrganization?.id)
            .map((item) => ({
              value: item.id,
              label: item.displayName,
              ...(item.number ? { meta: item.number } : {}),
            })),
        ];
        return (
          <FormField
            label={contactText('parentLabel')}
            error={errors.parentOrganizationId?.message}
            className="col-span-full"
          >
            <Combobox
              options={options}
              value={field.value === '' ? NO_PARENT : field.value}
              onValueChange={(value) => {
                field.onChange(value === NO_PARENT ? '' : value);
              }}
              onSearch={setText}
              loading={search.isFetching}
              placeholder={contactText('parentPlaceholder')}
            />
          </FormField>
        );
      }}
    />
  );
}

// UI-CANDIDATE: a repeating group of fields with "add" and "remove" (addresses, channels, bank
// accounts, free fields below) – built here from FormSection, FormField and IconButton.
function AddressSection({ form }: { form: Form }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'addresses' });
  const { errors } = form.formState;
  return (
    <FormSection title={contactText('sectionAddresses')} columns="2">
      {fields.map((row, index) => {
        const n = index + 1;
        const rowErrors = errors.addresses?.[index];
        return (
          <div key={row.id} className="col-span-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-meta-strong">{contactText('addressN', { n })}</span>
              {fields.length > 1 ? (
                <IconButton
                  variant="quiet"
                  size="sm"
                  icon={Trash2}
                  label={contactText('removeAddress', { n })}
                  onClick={() => {
                    remove(index);
                  }}
                />
              ) : null}
            </div>
            <FormField label={contactText('streetLabel')} error={rowErrors?.street?.message}>
              <Input
                autoComplete="street-address"
                aria-label={`${contactText('streetLabel')} ${String(n)}`}
                {...form.register(`addresses.${index}.street`)}
              />
            </FormField>
            <FormField label={contactText('additionLabel')}>
              <Input
                aria-label={`${contactText('additionLabel')} ${String(n)}`}
                {...form.register(`addresses.${index}.addressAddition`)}
              />
            </FormField>
            <FormField label={contactText('zipLabel')} error={rowErrors?.zip?.message}>
              <Input
                autoComplete="postal-code"
                aria-label={`${contactText('zipLabel')} ${String(n)}`}
                {...form.register(`addresses.${index}.zip`)}
              />
            </FormField>
            <FormField label={contactText('cityLabel')} error={rowErrors?.city?.message}>
              <Input
                autoComplete="address-level2"
                aria-label={`${contactText('cityLabel')} ${String(n)}`}
                {...form.register(`addresses.${index}.city`)}
              />
            </FormField>
            <FormField label={contactText('countryLabel')} error={rowErrors?.country?.message}>
              <Input
                autoComplete="country"
                aria-label={`${contactText('countryLabel')} ${String(n)}`}
                {...form.register(`addresses.${index}.country`)}
              />
            </FormField>
            <Controller
              control={form.control}
              name={`addresses.${index}.isBilling`}
              render={({ field }) => (
                <Checkbox
                  label={contactText('billingAddress')}
                  aria-label={`${contactText('billingAddress')} ${String(n)}`}
                  checked={field.value}
                  onCheckedChange={(checked) => {
                    // Only one address is the billing address.
                    fields.forEach((_, other) => {
                      form.setValue(`addresses.${other}.isBilling`, checked && other === index);
                    });
                  }}
                />
              )}
            />
          </div>
        );
      })}
      <div className="col-span-full">
        <Button
          variant="quiet"
          size="sm"
          icon={Plus}
          onClick={() => {
            append(emptyAddress(false));
          }}
        >
          {contactText('addAddress')}
        </Button>
      </div>
    </FormSection>
  );
}

function ChannelSection({ form }: { form: Form }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'channels' });
  const { errors } = form.formState;
  const kinds = useMemo(
    () => [
      { value: 'email', label: contactText('channelEmail') },
      { value: 'phone', label: contactText('channelPhone') },
      { value: 'web', label: contactText('channelWeb') },
    ],
    [],
  );
  const watched = useWatch({ control: form.control, name: 'channels' });
  return (
    <FormSection title={contactText('sectionChannels')} columns="2">
      {fields.map((row, index) => {
        const n = index + 1;
        const isEmail = watched[index]?.kind === 'email';
        return (
          <div key={row.id} className="col-span-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-meta-strong">{contactText('channelN', { n })}</span>
              {fields.length > 1 ? (
                <IconButton
                  variant="quiet"
                  size="sm"
                  icon={Trash2}
                  label={contactText('removeChannel', { n })}
                  onClick={() => {
                    remove(index);
                  }}
                />
              ) : null}
            </div>
            <FormField label={contactText('channelKindLabel')}>
              <Controller
                control={form.control}
                name={`channels.${index}.kind`}
                render={({ field }) => (
                  <Select
                    aria-label={`${contactText('channelKindLabel')} ${String(n)}`}
                    options={kinds}
                    value={field.value}
                    onValueChange={(value) => {
                      field.onChange(value);
                      if (value !== 'email')
                        form.setValue(`channels.${index}.isBillingEmail`, false);
                    }}
                  />
                )}
              />
            </FormField>
            <FormField
              label={contactText('channelValueLabel')}
              error={errors.channels?.[index]?.value?.message}
            >
              <Input
                aria-label={`${contactText('channelValueLabel')} ${String(n)}`}
                inputMode={isEmail ? 'email' : undefined}
                {...form.register(`channels.${index}.value`)}
              />
            </FormField>
            {isEmail ? (
              <Controller
                control={form.control}
                name={`channels.${index}.isBillingEmail`}
                render={({ field }) => (
                  <Checkbox
                    label={contactText('billingEmail')}
                    aria-label={`${contactText('billingEmail')} (${String(n)})`}
                    checked={field.value}
                    onCheckedChange={(checked) => {
                      // Only one e-mail address receives the invoices.
                      fields.forEach((_, other) => {
                        form.setValue(
                          `channels.${other}.isBillingEmail`,
                          checked && other === index,
                        );
                      });
                    }}
                  />
                )}
              />
            ) : null}
          </div>
        );
      })}
      <div className="col-span-full">
        <Button
          variant="quiet"
          size="sm"
          icon={Plus}
          onClick={() => {
            append(emptyChannel('email'));
          }}
        >
          {contactText('addChannel')}
        </Button>
      </div>
    </FormSection>
  );
}

function TaxSection({ form }: { form: Form }) {
  const { errors } = form.formState;
  return (
    <FormSection title={contactText('sectionTax')} columns="2">
      <FormField
        label={contactText('customerKindLabel')}
        hint={contactText('customerKindHint')}
        className="col-span-full"
      >
        <Controller
          control={form.control}
          name="customerKind"
          render={({ field }) => (
            <SegmentedControl
              aria-label={contactText('customerKindLabel')}
              value={field.value}
              onValueChange={field.onChange}
              items={[
                { value: 'business', label: contactText('factBusiness') },
                { value: 'private', label: contactText('factPrivate') },
              ]}
            />
          )}
        />
      </FormField>
      <FormField
        label={contactText('vatIdLabel')}
        hint={contactText('vatIdHint')}
        error={errors.vatId?.message}
        className="col-span-full"
      >
        <Input {...form.register('vatId')} />
      </FormField>
    </FormSection>
  );
}

function TermsSection({ form }: { form: Form }) {
  const { errors } = form.formState;
  return (
    <FormSection title={contactText('sectionTerms')}>
      <FormField
        label={contactText('paymentTermLabel')}
        hint={contactText('paymentTermHint')}
        error={errors.paymentTermDays?.message}
      >
        <Input
          inputMode="numeric"
          addon={contactText('paymentTermUnit')}
          {...form.register('paymentTermDays')}
        />
      </FormField>
    </FormSection>
  );
}

function BankSection({ form }: { form: Form }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'bankAccounts' });
  const { errors } = form.formState;
  return (
    <FormSection title={contactText('sectionBank')} columns="2">
      {fields.map((row, index) => {
        const n = index + 1;
        return (
          <div key={row.id} className="col-span-full flex flex-col gap-3">
            {fields.length > 1 ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-meta-strong">{contactText('bankN', { n })}</span>
                <IconButton
                  variant="quiet"
                  size="sm"
                  icon={Trash2}
                  label={contactText('removeBank', { n })}
                  onClick={() => {
                    remove(index);
                  }}
                />
              </div>
            ) : null}
            <FormField
              label={contactText('ibanLabel')}
              hint={index === 0 ? contactText('ibanHint') : undefined}
              error={errors.bankAccounts?.[index]?.iban?.message}
            >
              <Input
                aria-label={
                  fields.length > 1 ? `${contactText('ibanLabel')} ${String(n)}` : undefined
                }
                autoComplete="off"
                {...form.register(`bankAccounts.${index}.iban`)}
              />
            </FormField>
            <FormField label={contactText('ibanHolderLabel')}>
              <Input
                aria-label={
                  fields.length > 1 ? `${contactText('ibanHolderLabel')} ${String(n)}` : undefined
                }
                {...form.register(`bankAccounts.${index}.holder`)}
              />
            </FormField>
          </div>
        );
      })}
      {fields.length < 5 ? (
        <div className="col-span-full">
          <Button
            variant="quiet"
            size="sm"
            icon={Plus}
            onClick={() => {
              append({ iban: '', holder: '' });
            }}
          >
            {contactText('addBank')}
          </Button>
        </div>
      ) : null}
    </FormSection>
  );
}

function NotesSection({ form }: { form: Form }) {
  return (
    <FormSection title={contactText('sectionNotes')}>
      <FormField label={contactText('notesLabel')} hint={contactText('notesHint')}>
        <Input multiline="auto" {...form.register('notes')} />
      </FormField>
    </FormSection>
  );
}

function CustomSection({ form }: { form: Form }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'customFields' });
  return (
    <FormSection title={contactText('sectionCustom')} columns="2">
      {fields.map((row, index) => {
        const n = index + 1;
        return (
          <div key={row.id} className="col-span-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-meta-strong">{contactText('customN', { n })}</span>
              <IconButton
                variant="quiet"
                size="sm"
                icon={Trash2}
                label={contactText('removeCustom', { n })}
                onClick={() => {
                  remove(index);
                }}
              />
            </div>
            <FormField label={contactText('customLabelLabel')}>
              <Input
                aria-label={`${contactText('customLabelLabel')} ${String(n)}`}
                {...form.register(`customFields.${index}.label`)}
              />
            </FormField>
            <FormField label={contactText('customValueLabel')}>
              <Input
                aria-label={`${contactText('customValueLabel')} ${String(n)}`}
                {...form.register(`customFields.${index}.value`)}
              />
            </FormField>
          </div>
        );
      })}
      <div className="col-span-full">
        <Button
          variant="quiet"
          size="sm"
          icon={Plus}
          onClick={() => {
            append({ label: '', value: '' });
          }}
        >
          {contactText('addCustom')}
        </Button>
      </div>
    </FormSection>
  );
}
