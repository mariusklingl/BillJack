import {
  MAX_COVERAGE_GAP_DAYS,
  MAX_STALE_IMPORT_DAYS,
  type CompanyProfile,
  type updateCompanyProfileRequestSchema,
} from '@billjack/contracts';
import type { z } from 'zod';
import { useEffect, useState } from 'react';
import { Controller } from 'react-hook-form';
import { applyApiError, FormBanner, useApiForm, type ErrorNotice } from '../../../forms/index.ts';
import {
  Button,
  FormField,
  FormSection,
  FormSectionStatus,
  Input,
  MoneyInput,
  formatDate,
  toast,
} from '../../../ui/index.ts';
import { useSettingsMutation } from '../api.ts';
import {
  COMPANY_FIELDS,
  companyFormDefaults,
  companyFormSchema,
  type CompanyFormInput,
} from '../company-form.ts';
import { settingsText } from '../settings.messages.ts';
import { LogoField } from './LogoField.tsx';

/** The message of a field error; a list field (one error per line) has one per entry. */
function messageOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('message' in value)) return undefined;
  return typeof value.message === 'string' ? value.message : undefined;
}

type CompanyRequest = z.output<typeof updateCompanyProfileRequestSchema>;

/**
 * Firma, Kontakt, Steuer, Zahlungen and private accounts of SCR-70 in one form: the API takes
 * the whole profile in one request, so there is one "Speichern" for all sections.
 */
export function CompanyForm({
  profile,
  canManage,
}: {
  profile: CompanyProfile;
  canManage: boolean;
}) {
  const form = useApiForm(companyFormSchema, companyFormDefaults(profile));
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const save = useSettingsMutation((api, values: CompanyRequest) => api.company.save(values));
  const { errors, isDirty } = form.formState;
  const { reset } = form;
  useEffect(() => {
    reset(companyFormDefaults(profile));
  }, [profile, reset]);

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await save.mutateAsync({ ...values, defaultUnitId: profile.defaultUnitId });
      toast({ tone: 'positive', title: settingsText('companySaved') });
    } catch (error) {
      setNotice(applyApiError(form, error, COMPANY_FIELDS));
    }
  });

  const field = (name: keyof CompanyFormInput) => ({
    ...form.register(name),
    readOnly: !canManage,
  });
  const error = (name: keyof CompanyFormInput): string | undefined => {
    const found: unknown = errors[name];
    return Array.isArray(found) ? found.map(messageOf).find(Boolean) : messageOf(found);
  };

  return (
    <form
      noValidate
      aria-label={settingsText('companyTitle')}
      className="m-0 flex flex-col"
      onSubmit={(event) => {
        void onSubmit(event);
      }}
    >
      <FormBanner notice={notice} />
      <FormSection
        variant="settings"
        title={settingsText('firmTitle')}
        description={settingsText('firmDescription')}
        columns="2"
      >
        <LogoField profile={profile} canManage={canManage} />
        <FormField
          label={settingsText('fieldName')}
          error={error('name')}
          className="col-span-full"
        >
          <Input autoComplete="organization" {...field('name')} />
        </FormField>
        <FormField
          label={settingsText('fieldNameAddition')}
          hint={settingsText('fieldNameAdditionHint')}
          error={error('nameAddition')}
          className="col-span-full"
        >
          <Input {...field('nameAddition')} />
        </FormField>
        <FormField label={settingsText('fieldOwner')} error={error('owner')}>
          <Input {...field('owner')} />
        </FormField>
        <FormField label={settingsText('fieldLegalForm')} error={error('legalForm')}>
          <Input {...field('legalForm')} />
        </FormField>
        <FormField
          label={settingsText('fieldStreet')}
          error={error('street')}
          className="col-span-full"
        >
          <Input autoComplete="street-address" {...field('street')} />
        </FormField>
        <FormField label={settingsText('fieldZip')} error={error('zip')}>
          <Input autoComplete="postal-code" {...field('zip')} />
        </FormField>
        <FormField label={settingsText('fieldCity')} error={error('city')}>
          <Input autoComplete="address-level2" {...field('city')} />
        </FormField>
        <FormField
          label={settingsText('fieldCountry')}
          hint={settingsText('fieldCountryHint')}
          error={error('country')}
        >
          <Input maxLength={2} {...field('country')} />
        </FormField>
      </FormSection>

      <FormSection
        variant="settings"
        title={settingsText('contactTitle')}
        description={settingsText('contactDescription')}
        columns="2"
      >
        <FormField label={settingsText('fieldEmail')} error={error('email')}>
          <Input type="email" autoComplete="email" {...field('email')} />
        </FormField>
        <FormField label={settingsText('fieldPhone')} error={error('phone')}>
          <Input type="tel" autoComplete="tel" {...field('phone')} />
        </FormField>
        <FormField
          label={settingsText('fieldWebsite')}
          error={error('website')}
          className="col-span-full"
        >
          <Input type="url" {...field('website')} />
        </FormField>
      </FormSection>

      <FormSection
        variant="settings"
        title={settingsText('taxTitle')}
        description={settingsText('taxDescription')}
        columns="2"
      >
        <FormField
          label={settingsText('fieldTaxNumber')}
          hint={settingsText('fieldTaxNumberHint')}
          error={error('taxNumber')}
          className="col-span-full"
        >
          <Input {...field('taxNumber')} />
        </FormField>
        <FormField
          label={settingsText('fieldVatId')}
          hint={settingsText('fieldVatIdHint')}
          error={error('vatId')}
        >
          <Input {...field('vatId')} />
        </FormField>
      </FormSection>

      <FormSection
        variant="settings"
        title={settingsText('paymentTitle')}
        description={settingsText('paymentDescription')}
      >
        <FormField
          label={settingsText('fieldPaymentTerm')}
          hint={settingsText('fieldPaymentTermHint')}
          error={error('defaultPaymentTermDays')}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            max={365}
            addon={settingsText('paymentTermUnit')}
            className="max-w-field-min"
            {...field('defaultPaymentTermDays')}
          />
        </FormField>
        <FormField
          label={settingsText('fieldWriteoffLimit')}
          hint={settingsText('fieldWriteoffLimitHint')}
          error={error('writeoffLimitCents')}
        >
          <Controller
            control={form.control}
            name="writeoffLimitCents"
            render={({ field: control }) => (
              <MoneyInput
                className="max-w-field-min"
                value={control.value}
                readOnly={!canManage}
                name={control.name}
                ref={control.ref}
                onBlur={control.onBlur}
                onValueChange={control.onChange}
              />
            )}
          />
        </FormField>
      </FormSection>

      <FormSection
        variant="settings"
        title={settingsText('statementsTitle')}
        description={settingsText('statementsDescription')}
      >
        <FormField
          label={settingsText('fieldCoverageGapDays')}
          hint={settingsText('fieldCoverageGapDaysHint')}
          error={error('coverageGapDays')}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_COVERAGE_GAP_DAYS}
            addon={settingsText('daysUnit')}
            className="max-w-field-min"
            {...field('coverageGapDays')}
          />
        </FormField>
        <FormField
          label={settingsText('fieldStaleImportDays')}
          hint={settingsText('fieldStaleImportDaysHint')}
          error={error('staleImportDays')}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_STALE_IMPORT_DAYS}
            addon={settingsText('daysUnit')}
            className="max-w-field-min"
            {...field('staleImportDays')}
          />
        </FormField>
      </FormSection>

      {profile.ownPrivateIbans !== undefined ? (
        <FormSection
          variant="settings"
          title={settingsText('privateTitle')}
          description={settingsText('privateDescription')}
          footer={
            canManage ? (
              <>
                <FormSectionStatus state={isDirty ? 'dirty' : 'saved'}>
                  {isDirty
                    ? settingsText('unsaved')
                    : profile.updatedAt
                      ? settingsText('savedAt', {
                          date: formatDate(profile.updatedAt.slice(0, 10)),
                        })
                      : settingsText('saved')}
                </FormSectionStatus>
                <Button type="submit" variant="primary" loading={save.isPending}>
                  {settingsText('saveAll')}
                </Button>
              </>
            ) : undefined
          }
        >
          <FormField
            label={settingsText('fieldPrivateIbans')}
            hint={settingsText('fieldPrivateIbansHint')}
            error={error('ownPrivateIbans')}
          >
            <Input multiline="auto" spellCheck={false} {...field('ownPrivateIbans')} />
          </FormField>
        </FormSection>
      ) : null}
    </form>
  );
}
